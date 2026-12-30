const { after, before, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const h = require('./helpers');
const { Activity, Category, Document, Notification, ResourceType, Skill, User, WorkLog } = require('../src/models');

const { request, createSession, MISSING_ID } = h;
let coordinator;
let volunteer;
let legal;

before(async () => {
  await h.start();
  coordinator = await createSession('COORDINATOR');
  volunteer = await createSession();
  legal = await createSession('LEGAL');
});
after(h.stop);

const get = async (session, url, params = {}) =>
  request('GET', `${url}?${new URLSearchParams(params)}`, { token: session.token });
const ok = async (...args) => {
  const { status, data } = await get(...args);
  assert.equal(status, 200, JSON.stringify(data));
  return data;
};
// * Every test looks for its own mark: other test files write to the same database
const mark = () => randomUUID().slice(0, 13);
const names = (list, field = 'name') => list.map((item) => item[field]);

const createUsers = (list) =>
  User.bulkCreate(
    list.map((user) => ({
      email: h.uniqueEmail(), password_hash: 'x', country: 'ES', city: 'Madrid', role: 'VOLUNTEER', ...user,
    }))
  );

describe('pages', () => {
  it('goes through every entry once, even when they share the date', async () => {
    const reader = await createSession();
    const created_at = new Date();
    await Notification.bulkCreate(
      Array.from({ length: 23 }, (_, i) => ({
        sender_id: coordinator.id, receiver_id: reader.id, message: `m${i}`, is_read: i < 3, created_at,
      }))
    );

    const seen = [];
    for (const page of [1, 2, 3]) {
      const { data, pagination, unread } = await ok(reader, '/notification', { page, page_size: 10 });
      assert.deepEqual(pagination, { page, page_size: 10, total: 23, total_pages: 3 });
      assert.equal(unread, 20, 'counts every page');
      seen.push(...names(data, 'id'));
    }
    assert.equal(seen.length, 23);
    assert.equal(new Set(seen).size, 23);

    const first = await ok(reader, '/notification');
    assert.equal(first.data.length, 20, 'limited by default');
    const beyond = await ok(reader, '/notification', { page: 99, page_size: 10 });
    assert.equal(beyond.pagination.page, 3, 'the last page');
    assert.equal(beyond.data.length, 3);
  });

  it('answers an empty list with one empty page', async () => {
    const { worklog, pagination } = await ok(await createSession(), '/worklog/me');
    assert.deepEqual(worklog, []);
    assert.deepEqual(pagination, { page: 1, page_size: 20, total: 0, total_pages: 1 });
  });

  it('rejects invalid parameters in every list', async () => {
    const lists = ['/users', '/activity', '/document', '/notification', '/worklog/me', '/worklog/pending', `/worklog/user/${MISSING_ID}`];
    for (const url of lists) {
      for (const query of ['page=0', 'page=x', 'page=1.5', 'page_size=101', 'page_size=0', 'page=1&page=2']) {
        const { status, data } = await request('GET', `${url}?${query}`, { token: coordinator.token });
        assert.equal(status, 400, `${url}?${query}`);
        assert.match(data.error[0], /^page/);
      }
    }
    for (const [url, params] of [
      ['/users', { status: 'x' }], ['/users', { role: 'ADMIN' }], ['/users', { hours_over: 'x' }],
      ['/users', { joined_from: '2026' }], ['/users', { search: 'x'.repeat(101) }],
      ['/activity', { upcoming_from: '2026-02-31' }], ['/activity', { unassigned_to: 'x' }],
      ['/document', { restricted: 'x' }], ['/document', { category_id: 'x' }], ['/document/summary', { category_id: 'x' }],
      ['/worklog/me', { status: 'x' }], ['/worklog/me', { sort: 'hours' }], ['/worklog/me/week', {}],
    ]) {
      assert.equal((await get(coordinator, url, params)).status, 400, `${url} ${JSON.stringify(params)}`);
    }
  });

  it('keeps the figures of other people for coordinators', async () => {
    for (const url of ['/users/summary', `/worklog/user/${volunteer.id}/summary`]) {
      assert.equal((await request('GET', url)).status, 401);
      assert.equal((await get(volunteer, url)).status, 403);
      assert.equal((await get(legal, url)).status, 403);
      assert.equal((await get(coordinator, url)).status, 200);
    }
    for (const url of ['/activity/summary', '/document/summary', '/worklog/me/summary', '/worklog/me/week']) {
      assert.equal((await request('GET', url)).status, 401);
    }
  });
});

describe('searches', () => {
  it('takes the wildcards and quotes literally and ignores case', async () => {
    const id = mark();
    await Activity.bulkCreate(
      [`${id} 100% real`, `${id} 100 real`, `${id} a_b`, `${id} axb`, `${id} c\\d`, `${id} O'Hara`].map((title) => ({
        title, date: '2099-01-01', created_by: coordinator.id,
      }))
    );
    const search = async (text) => names((await ok(volunteer, '/activity', { search: `${id} ${text}` })).activities, 'title');

    assert.deepEqual(await search('100%'), [`${id} 100% real`]);
    assert.deepEqual(await search('a_b'), [`${id} a_b`]);
    assert.deepEqual(await search('c\\d'), [`${id} c\\d`]);
    assert.deepEqual(await search("o'hara"), [`${id} O'Hara`]);
    assert.equal((await search('')).length, 6, 'the spaces around do not count');
    assert.equal((await get(volunteer, '/activity', { search: 'a\0b' })).status, 200);
    assert.ok((await ok(volunteer, '/activity', { search: '  ' })).pagination.total >= 6, 'empty: no filter');
  });
});

describe('list of users', () => {
  const list = async (params) => (await ok(coordinator, '/users', { page_size: 100, ...params })).users;

  it('searches by name, email and skill', async () => {
    const id = mark();
    const [byName, byEmail, bySkill] = await createUsers([
      { name: `Ana ${id}` }, { name: 'Eva', email: `${id}@example.test` }, { name: 'Leo' },
    ]);
    const skills = await Skill.bulkCreate(['a', 'b'].map((s) => ({ name: `${id} ${s}`, created_by: coordinator.id })));
    await bySkill.setSkills(skills);

    const found = await list({ search: id.toUpperCase() });
    assert.deepEqual(names(found, 'id').sort(), [byName.id, byEmail.id, bySkill.id].sort());
    assert.equal(found.find((user) => user.id === bySkill.id).skills.length, 2);
    assert.deepEqual(names(await list({ name: id }), 'id'), [byName.id], 'only the name');
    assert.ok(found.every((user) => user.password_hash === undefined));
  });

  it('counts the people, not their activities', async () => {
    const id = mark();
    const users = await createUsers(Array.from({ length: 3 }, (_, i) => ({ name: `${id} ${i}` })));
    const activities = await Activity.bulkCreate(
      Array.from({ length: 4 }, () => ({ title: id, date: '2099-01-01', created_by: coordinator.id }))
    );
    for (const user of users) await user.setVolunteerActivities(activities);

    const { users: page, pagination } = await ok(coordinator, '/users', { name: id, page_size: 2 });
    assert.equal(page.length, 2);
    assert.ok(page.every((user) => user.volunteerActivities.length === 4));
    assert.equal(pagination.total, 3);

    const { activities: listed, pagination: other } = await ok(coordinator, '/activity', { search: id, page_size: 3 });
    assert.equal(listed.length, 3);
    assert.ok(listed.every((activity) => activity.total_volunteers === 3));
    assert.equal(other.total, 4);
  });

  it('filters by status, role and date', async () => {
    const name = mark();
    await createUsers([
      { name: `${name} 1`, createdAt: '2025-03-01T00:00:00Z' },
      { name: `${name} 2`, is_active: false, createdAt: '2025-06-01T00:00:00Z' },
      { name: `${name} 3`, role: 'LEGAL', createdAt: '2026-03-01T00:00:00Z' },
    ]);
    const found = async (params) => names(await list({ name, ...params })).map((n) => n.at(-1)).sort().join('');

    assert.equal(await found({}), '123');
    assert.equal(await found({ status: 'active' }), '13');
    assert.equal(await found({ status: 'inactive' }), '2');
    assert.equal(await found({ role: 'LEGAL' }), '3');
    assert.equal(await found({ joined_from: '2025-06-01T02:00:00+02:00' }), '23', 'the start is included');
    assert.equal(await found({ joined_from: '2025-01-01T00:00:00Z', joined_before: '2025-06-01T00:00:00Z' }), '1');
    assert.equal(await found({ role: 'VOLUNTEER', status: 'active' }), '1', 'all at once');
  });

  it('filters by accepted hours and by activities', async () => {
    const name = mark();
    const users = await createUsers(['0', '50', '51'].map((hours) => ({ name: `${name} ${hours}` })));
    const entry = (user, hours, status) => ({ user_id: user.id, week_start: '2026-01-05', hours, status });
    await WorkLog.bulkCreate([
      entry(users[0], 90, 'rejected'),
      entry(users[1], 30, 'approved'), entry(users[1], 20, 'pending'),
      entry(users[2], 50.5, 'approved'),
    ]);
    const activities = await Activity.bulkCreate(
      [1, 2].map(() => ({ title: name, date: '2099-01-01', created_by: coordinator.id }))
    );
    await users[1].setVolunteerActivities(activities.slice(0, 1));
    await users[2].setVolunteerActivities(activities);
    const found = async (params) => names(await list({ name, ...params })).map((n) => n.split(' ')[1]).sort().join();

    assert.equal(await found({ hours_up_to: 50 }), '0,50');
    assert.equal(await found({ hours_over: 50 }), '51');
    assert.equal(await found({ hours_over: 0, hours_up_to: 50 }), '50');
    assert.equal(await found({ events_up_to: 1 }), '0,50');
    assert.equal(await found({ events_over: 1 }), '51');
    assert.deepEqual((await list({ name })).map((u) => u.totalWorkHours).sort((a, b) => a - b), [0, 50, 50.5]);
  });

  it('gives the figures of the volunteers and the years of every user', async () => {
    const before = (await ok(coordinator, '/users/summary')).summary;
    await createUsers([
      { name: 'x' }, { name: 'x', is_active: false }, { name: 'x', role: 'LEGAL', createdAt: '2019-05-01T00:00:00Z' },
    ]);
    const { summary } = await ok(coordinator, '/users/summary');
    // Other files create users at the same time
    assert.ok(summary.total >= before.total + 2);
    assert.ok(summary.active >= before.active + 1);
    assert.ok(summary.active < summary.total);
    assert.ok(summary.new_this_month >= before.new_this_month + 2);
    assert.ok(summary.join_years.includes(2019));
    assert.deepEqual(summary.join_years, [...new Set(summary.join_years)].sort((a, b) => b - a));
  });
});

describe('list of activities', () => {
  it('lists the next ones, nearest first, and those a person is not assigned to', async () => {
    const id = mark();
    const [far, past, near] = await Activity.bulkCreate(
      ['2099-03-01', '2099-01-01', '2099-02-01'].map((date) => ({ title: id, date, created_by: coordinator.id }))
    );
    const find = async (params) => names((await ok(coordinator, '/activity', { search: id, ...params })).activities, 'id');
    assert.deepEqual(await find({ upcoming_from: '2099-02-01' }), [near.id, far.id]);

    await far.addVolunteer(volunteer.id);
    assert.deepEqual((await find({ unassigned_to: volunteer.id })).sort(), [past.id, near.id].sort());
    assert.equal((await get(volunteer, '/activity', { unassigned_to: volunteer.id })).status, 403);

    const { summary } = await ok(volunteer, '/activity/summary');
    assert.ok(summary.upcoming >= 3 && summary.total >= summary.upcoming);
  });
});

describe('list of hours', () => {
  it('searches, filters and adds up only the entries of the person', async () => {
    const person = await createSession();
    const activity = await Activity.create({ title: 'Huerto', description: 'Riego', date: '2099-01-01', created_by: coordinator.id });
    const month = new Date();
    const thisMonth = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}-01`;
    const entry = (notes, hours, status, week_start, extra) =>
      ({ user_id: person.id, notes, hours, status, week_start, created_at: new Date(), ...extra });
    await WorkLog.bulkCreate([
      entry('uno', 1.5, 'approved', '2025-01-06', { created_at: new Date(Date.now() + 1000) }),
      entry('dos', 2, 'pending', thisMonth, { activity_id: activity.id }),
      entry('tres', 4, 'rejected', thisMonth),
      { ...entry('uno', 30, 'approved', thisMonth), user_id: volunteer.id },
    ]);
    const notes = async (params) => names((await ok(person, '/worklog/me', params)).worklog, 'notes');

    assert.equal((await notes())[0], 'uno', 'the last one logged');
    assert.equal((await notes({ sort: 'week' })).at(-1), 'uno', 'the oldest week');
    assert.deepEqual(await notes({ search: 'UNO' }), ['uno']);
    assert.deepEqual(await notes({ search: 'huerto' }), ['dos']);
    assert.deepEqual(await notes({ search: 'riego' }), ['dos']);
    assert.deepEqual(await notes({ status: 'rejected' }), ['tres']);
    assert.deepEqual(await notes({ status: 'rejected', search: 'uno' }), []);

    const expected = { entries: 3, total_hours: 3.5, approved_hours: 1.5, pending_hours: 2, hours_this_month: 2 };
    assert.deepEqual((await ok(person, '/worklog/me/summary')).summary, expected);
    assert.deepEqual((await ok(coordinator, `/worklog/user/${person.id}/summary`)).summary, expected);
    const seen = await ok(coordinator, `/worklog/user/${person.id}`, { page_size: 2 });
    assert.equal(seen.worklog.length, 2);
    assert.equal(seen.pagination.total, 3);
  });

  it('gives the hours used in a week, without the rejected ones', async () => {
    const person = await createSession();
    await WorkLog.bulkCreate(
      [['2026-12-07', 6, 'approved'], ['2026-12-09', 4.5, 'pending'], ['2026-12-07', 9, 'rejected'], ['2026-12-14', 1, 'pending']]
        .map(([week_start, hours, status]) => ({ user_id: person.id, week_start, hours, status }))
    );
    const week = async (date) => (await ok(person, '/worklog/me/week', { date })).week;
    assert.deepEqual(await week('2026-12-13'), { week_start: '2026-12-07', hours: 10.5 });
    assert.deepEqual(await week('2026-12-21'), { week_start: '2026-12-21', hours: 0 });
  });
});

describe('list of documents', () => {
  it('filters without ever revealing the restricted ones', async () => {
    const id = mark();
    const category = await Category.create({ name: randomUUID() });
    const type = await ResourceType.create({ name: randomUUID() });
    const document = (filename, extra) =>
      ({ user_id: coordinator.id, filename, mimetype: 'text/plain', storage_path: 'x', type: 'x', ...extra });
    await Document.bulkCreate([
      document(`${id} a`, { downloads: 3, resource_type_id: type.id, category_id: category.id }),
      document('b', { description: id, downloads: 2 }),
      document('c', { tags: JSON.stringify([id]), downloads: 4, restricted: true, resource_type_id: type.id }),
    ]);
    const found = async (session, params) =>
      names((await ok(session, '/document', { search: id, ...params })).documents, 'filename').map((n) => n.at(-1)).sort().join('');

    assert.equal(await found(legal, {}), 'abc');
    assert.equal(await found(legal, { restricted: true }), 'c');
    assert.equal(await found(legal, { restricted: false }), 'ab');
    assert.equal(await found(legal, { category_id: category.id }), 'a');
    assert.equal(await found(legal, { resource_type_id: type.id }), 'ac');
    assert.equal(await found(volunteer, {}), 'ab');
    assert.equal(await found(volunteer, { restricted: true }), '');
    assert.equal(await found(volunteer, { resource_type_id: type.id }), 'a');

    const summary = async (session) => {
      const data = (await ok(session, '/document/summary', { search: id })).summary;
      return { ...data, by_type: data.by_type.sort((a, b) => a.total - b.total || String(a.resource_type_id).localeCompare(String(b.resource_type_id))) };
    };
    const seenByLegal = await summary(legal);
    assert.deepEqual([seenByLegal.total, seenByLegal.restricted, seenByLegal.downloads], [3, 1, 9]);
    assert.deepEqual(seenByLegal.by_type, [{ resource_type_id: null, total: 1 }, { resource_type_id: type.id, total: 2 }]);
    const seenByVolunteer = await summary(volunteer);
    assert.deepEqual([seenByVolunteer.total, seenByVolunteer.restricted, seenByVolunteer.downloads], [2, 0, 5]);
    assert.ok((await ok(legal, '/document', { search: id })).documents.every((d) => d.storage_path === undefined));
  });
});
