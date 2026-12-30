const { after, before, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const h = require('./helpers');
const { Activity, Project, User, WorkLog } = require('../src/models');

const { request, createSession, MISSING_ID } = h;
let coordinator;
let manager;
let member;
let outsider;
let legal;

before(async () => {
  await h.start();
  [coordinator, manager, member, outsider, legal] = await Promise.all([
    createSession('COORDINATOR'), createSession(), createSession(), createSession(), createSession('LEGAL'),
  ]);
});
after(h.stop);

const call = async (session, method, url, body) => request(method, `/project${url}`, { token: session.token, body });
const ok = async (...args) => {
  const { status, data } = await call(...args);
  assert.ok(status < 300, `${status} ${JSON.stringify(data)}`);
  return data;
};
const fails = async (expected, ...args) => {
  const { status, data } = await call(...args);
  assert.equal(status, expected, `${args[1]} ${args[2]}: ${JSON.stringify(data)}`);
  return data.error;
};
const mark = () => randomUUID().slice(0, 13);
const createProject = async (data = {}) =>
  (await ok(coordinator, 'POST', '/create', { name: `Project ${mark()}`, manager_id: manager.id, ...data })).project;
const createActivity = (data = {}) =>
  Activity.create({ title: `Activity ${mark()}`, date: '2026-05-04', created_by: coordinator.id, ...data });

describe('projects', () => {
  it('creates one with its details', async () => {
    const name = `Huerto ${mark()}`;
    const project = await createProject({ name, description: 'Vecinal', status: 'active', start_date: '2026-01-01', end_date: '2026-06-30' });
    assert.deepEqual(project, {
      id: project.id, name, description: 'Vecinal', status: 'active', start_date: '2026-01-01', end_date: '2026-06-30',
      manager: { id: manager.id, name: 'Test VOLUNTEER' },
      total_volunteers: 0, total_activities: 0, approved_hours: 0, pending_hours: 0, can_manage: true,
    });
    assert.equal((await Project.findByPk(project.id)).created_by, coordinator.id);
  });

  it('rejects invalid data and repeated names', async () => {
    const { name } = await createProject();
    await fails(409, coordinator, 'POST', '/create', { name: name.toUpperCase() });
    for (const body of [
      {}, { name: ' ' }, { name: 'x'.repeat(256) }, { name: 'x', status: 'open' }, { name: 'x', start_date: '2026-02-31' },
      { name: 'x', start_date: '2026-02-02', end_date: '2026-02-01' }, { name: 'x', manager_id: 'x' },
    ]) {
      await fails(400, coordinator, 'POST', '/create', body);
    }
  });

  it('only accepts active volunteers and coordinators to be in charge or take part', async () => {
    const inactive = await createSession();
    await User.update({ is_active: false }, { where: { id: inactive.id } });
    const { id } = await createProject();
    for (const person of [legal.id, inactive.id, MISSING_ID]) {
      await fails(404, coordinator, 'POST', '/create', { name: mark(), manager_id: person });
      await fails(404, coordinator, 'PUT', `/${id}`, { manager_id: person });
      await fails(404, coordinator, 'POST', `/${id}/volunteers`, { volunteer_id: person });
    }
    await ok(coordinator, 'POST', `/${id}/volunteers`, { volunteer_id: coordinator.id });
  });

  it('changes only what is sent, checking the dates against the saved ones', async () => {
    const { id, name } = await createProject({ start_date: '2026-03-01', end_date: '2026-03-31', description: 'x' });
    await fails(400, coordinator, 'PUT', `/${id}`, { end_date: '2026-02-01' });
    const { project } = await ok(coordinator, 'PUT', `/${id}`, { status: 'completed', end_date: null });
    assert.equal(project.status, 'completed');
    assert.equal(project.end_date, null);
    assert.equal(project.start_date, '2026-03-01');
    assert.equal(project.description, 'x');
    assert.equal(project.manager.id, manager.id);
    await ok(coordinator, 'PUT', `/${id}`, { name: name.toUpperCase() });
    const other = await createProject();
    await fails(409, coordinator, 'PUT', `/${other.id}`, { name });
  });

  it('keeps the activities and their hours when it is deleted', async () => {
    const { id } = await createProject();
    const activity = await createActivity({ project_id: id });
    const entry = await WorkLog.create({ user_id: member.id, activity_id: activity.id, week_start: '2026-05-04', hours: 2 });
    await ok(coordinator, 'POST', `/${id}/volunteers`, { volunteer_id: member.id });
    await ok(coordinator, 'DELETE', `/${id}`);

    await fails(404, coordinator, 'GET', `/${id}`);
    assert.equal((await activity.reload()).project_id, null);
    assert.equal((await entry.reload()).activity_id, activity.id);
  });

  it('lists by pages, with search and status', async () => {
    const tag = mark();
    for (const status of ['planned', 'active', 'active']) await createProject({ name: `${tag} ${mark()}`, status });
    const list = (query) => ok(coordinator, 'GET', `?${new URLSearchParams({ search: tag, ...query })}`);
    assert.deepEqual((await list({ page: 2, page_size: 2 })).pagination, { page: 2, page_size: 2, total: 3, total_pages: 2 });
    assert.equal((await list({ status: 'active' })).projects.length, 2);
    await fails(400, coordinator, 'GET', '?status=open');
    await fails(400, coordinator, 'GET', '?page=0');
  });
});

describe('project permissions', () => {
  it('requires a session, and keeps legal out', async () => {
    const { id } = await createProject();
    assert.equal((await request('GET', '/project')).status, 401);
    await fails(403, legal, 'GET', '');
    await fails(403, legal, 'GET', `/${id}`);
  });

  it('shows volunteers only the projects they have a part in', async () => {
    const tag = mark();
    const { id } = await createProject({ name: `${tag} a` });
    await createProject({ name: `${tag} b`, manager_id: outsider.id });
    await ok(coordinator, 'POST', `/${id}/volunteers`, { volunteer_id: member.id });

    const visible = async (session) =>
      (await ok(session, 'GET', `?search=${tag}`)).projects.map((p) => [p.name.slice(-1), p.can_manage]);
    assert.deepEqual(await visible(member), [['a', false]]);
    assert.deepEqual(await visible(manager), [['a', true]]);
    assert.deepEqual(await visible(outsider), [['b', true]]);
    assert.equal((await visible(coordinator)).length, 2);

    assert.equal((await ok(member, 'GET', `/${id}`)).project.can_manage, false);
    for (const url of ['', '/volunteers', '/activities', '/volunteers/available', '/activities/available']) {
      await fails(404, outsider, 'GET', `/${id}${url}`);
      await fails(404, coordinator, 'GET', `/${MISSING_ID}${url}`);
    }
    await fails(400, coordinator, 'GET', '/x');
  });

  it('does not let participants or strangers change anything', async () => {
    const { id } = await createProject();
    const activity = await createActivity();
    await ok(coordinator, 'POST', `/${id}/volunteers`, { volunteer_id: member.id });
    const changes = [
      ['PUT', `/${id}`, { name: mark() }],
      ['POST', `/${id}/volunteers`, { volunteer_id: outsider.id }],
      ['DELETE', `/${id}/volunteers/${member.id}`],
      ['POST', `/${id}/activities`, { activity_id: activity.id }],
      ['DELETE', `/${id}/activities/${activity.id}`],
    ];
    for (const change of changes) {
      await fails(403, member, ...change);
      await fails(404, outsider, ...change);
      await fails(403, legal, ...change);
    }
    await fails(403, member, 'GET', `/${id}/volunteers/available`);
    await fails(403, member, 'GET', `/${id}/activities/available`);
  });

  it('lets the person in charge manage the project, but not create, delete or hand it over', async () => {
    const { id } = await createProject();
    const activity = await createActivity();
    await ok(manager, 'PUT', `/${id}`, { status: 'active', manager_id: manager.id });
    await ok(manager, 'POST', `/${id}/volunteers`, { volunteer_id: member.id });
    await ok(manager, 'POST', `/${id}/activities`, { activity_id: activity.id });

    await fails(403, manager, 'PUT', `/${id}`, { manager_id: member.id });
    await fails(403, manager, 'PUT', `/${id}`, { manager_id: null });
    await fails(403, manager, 'DELETE', `/${id}`);
    await fails(403, manager, 'POST', '/create', { name: mark() });

    await ok(coordinator, 'PUT', `/${id}`, { manager_id: null });
    await fails(404, manager, 'GET', `/${id}`);
  });
});

describe('project members and activities', () => {
  it('adds and removes people, giving only their names', async () => {
    const tag = mark();
    const { id } = await createProject();
    await User.update({ name: `Zoe ${tag}` }, { where: { id: outsider.id } });
    const available = async () => (await ok(manager, 'GET', `/${id}/volunteers/available?search=${tag}`)).volunteers;

    assert.deepEqual(await available(), [{ id: outsider.id, name: `Zoe ${tag}` }]);
    await ok(manager, 'POST', `/${id}/volunteers`, { volunteer_id: outsider.id });
    await ok(manager, 'POST', `/${id}/volunteers`, { volunteer_id: outsider.id });
    assert.deepEqual(await available(), []);
    const { volunteers, pagination } = await ok(outsider, 'GET', `/${id}/volunteers`);
    assert.deepEqual(volunteers, [{ id: outsider.id, name: `Zoe ${tag}` }]);
    assert.equal(pagination.total, 1);

    await ok(manager, 'DELETE', `/${id}/volunteers/${outsider.id}`);
    await fails(404, outsider, 'GET', `/${id}`);
    await fails(400, manager, 'DELETE', `/${id}/volunteers/x`);
    await fails(400, manager, 'POST', `/${id}/volunteers`, {});
  });

  it('does not offer legal or inactive people', async () => {
    const tag = mark();
    const { id } = await createProject();
    await User.bulkCreate([{ role: 'LEGAL' }, { is_active: false }, {}].map((data) => ({
      name: `Eva ${tag}`, email: h.uniqueEmail(), password_hash: 'x', country: 'ES', city: 'Madrid', ...data,
    })));
    assert.equal((await ok(coordinator, 'GET', `/${id}/volunteers/available?search=${tag}`)).volunteers.length, 1);
  });

  it('takes activities that do not belong to another project', async () => {
    const [first, second] = [await createProject(), await createProject()];
    const activity = await createActivity();
    const search = `search=${encodeURIComponent(activity.title)}`;
    const available = async () => (await ok(manager, 'GET', `/${second.id}/activities/available?${search}`)).activities.length;

    assert.equal(await available(), 1);
    const results = await Promise.all(
      [first, second].map(({ id }) => call(manager, 'POST', `/${id}/activities`, { activity_id: activity.id }))
    );
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409], 'only one gets it');
    assert.equal(await available(), 0);

    const [owner, other] = results[0].status === 200 ? [first, second] : [second, first];
    await ok(manager, 'POST', `/${owner.id}/activities`, { activity_id: activity.id });
    await ok(manager, 'DELETE', `/${other.id}/activities/${activity.id}`);
    assert.deepEqual((await ok(manager, 'GET', `/${owner.id}/activities`)).activities, [
      { id: activity.id, title: activity.title, description: null, date: '2026-05-04' },
    ]);
    await ok(manager, 'DELETE', `/${owner.id}/activities/${activity.id}`);
    assert.equal(await available(), 1);
    await fails(404, manager, 'POST', `/${first.id}/activities`, { activity_id: MISSING_ID });
  });

  it('adds up the hours of its activities, without the rejected ones', async () => {
    const { id } = await createProject();
    const [own, , foreign] = [await createActivity({ project_id: id }), await createActivity({ project_id: id }), await createActivity()];
    const entry = (activity, hours, status) => ({ user_id: member.id, activity_id: activity?.id, week_start: '2026-05-04', hours, status });
    await WorkLog.bulkCreate([
      entry(own, 2.5, 'approved'), entry(own, 1, 'approved'), entry(own, 4, 'pending'),
      entry(own, 8, 'rejected'), entry(foreign, 16, 'approved'), entry(null, 32, 'approved'),
    ]);
    const { project } = await ok(manager, 'GET', `/${id}`);
    assert.equal(project.approved_hours, 3.5);
    assert.equal(project.pending_hours, 4);
    assert.equal(project.total_activities, 2);
  });
});
