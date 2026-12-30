const { after, before, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const h = require('./helpers');
const { Category, WorkLog } = require('../src/models');
const { weekStartOf, currentWeekStart } = require('../src/utils/week');
const { createPasswordResetToken } = require('../src/services/authService');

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

const asCoordinator = (method, url, body) => request(method, url, { token: coordinator.token, body });
const asVolunteer = (method, url, body) => request(method, url, { token: volunteer.token, body });
const asLegal = (method, url, body) => request(method, url, { token: legal.token, body });
const createActivity = async () =>
  (await asCoordinator('POST', '/activity/create', { title: 'Activity', date: '2099-05-04' })).data.activity;

describe('access control', () => {
  const coordinatorOnly = [
    ['GET', '/users'],
    ['PUT', `/users/${MISSING_ID}`],
    ['PATCH', `/users/${MISSING_ID}/toggle-status`],
    ['POST', '/activity/create'],
    ['PUT', `/activity/${MISSING_ID}`],
    ['DELETE', `/activity/${MISSING_ID}`],
    ['POST', `/activity/${MISSING_ID}/assign`],
    ['GET', `/activity/${MISSING_ID}/volunteers`],
    ['POST', '/skill/create'],
    ['DELETE', `/skill/delete/${MISSING_ID}`],
    ['POST', '/notification/send'],
    ['POST', '/document/upload'],
    ['PATCH', `/document/${MISSING_ID}`],
    ['DELETE', `/document/${MISSING_ID}`],
    ['GET', '/worklog/pending'],
    ['GET', `/worklog/user/${MISSING_ID}`],
    ['PATCH', `/worklog/${MISSING_ID}/status`],
  ];
  for (const [method, url] of coordinatorOnly) {
    it(`${method} ${url} is closed to volunteers`, async () => {
      assert.equal((await request(method, url)).status, 401);
      assert.equal((await asVolunteer(method, url)).status, 403);
    });
  }

  it('gives LEGAL only the document routes', async () => {
    const own = ['/document/upload', `/document/${MISSING_ID}`];
    for (const [method, url] of coordinatorOnly) {
      if (method !== 'PATCH' && own.includes(url)) continue;
      assert.equal((await asLegal(method, url)).status, 403, `${method} ${url}`);
    }
  });

  it('requires a session to list skills', async () => {
    assert.equal((await request('GET', '/skill')).status, 401);
  });
});

describe('errors', () => {
  it('answers malformed ids and unknown routes quickly with a client error', async () => {
    const startedAt = Date.now();
    assert.equal((await asCoordinator('PUT', '/activity/abc', { title: 'x' })).status, 400);
    assert.equal((await asVolunteer('GET', '/document/abc/download')).status, 400);
    assert.equal((await asVolunteer('GET', '/nope')).status, 404);
    assert.ok(Date.now() - startedAt < 2000);
  });

  it('does not retry SQL errors', async () => {
    const { sequelize } = require('../src/models');
    const startedAt = Date.now();
    await assert.rejects(sequelize.query("select 'abc'::uuid"));
    assert.ok(Date.now() - startedAt < 1000);
  });
});

describe('activities', () => {
  it('creates, updates and deletes', async () => {
    const activity = await createActivity();
    assert.equal(activity.date, '2099-05-04');

    const updated = await asCoordinator('PUT', `/activity/${activity.id}`, { date: '2099-06-01' });
    assert.equal(updated.data.activity.date, '2099-06-01');
    assert.equal(updated.data.activity.title, 'Activity');

    assert.equal((await asCoordinator('DELETE', `/activity/${activity.id}`)).status, 200);
    assert.equal((await asCoordinator('DELETE', `/activity/${activity.id}`)).status, 404);
  });

  it('validates the date and the volunteer', async () => {
    const { status } = await asCoordinator('POST', '/activity/create', { title: 'x', date: '2026-02-31' });
    assert.equal(status, 400);

    const activity = await createActivity();
    const assign = (volunteer_id) =>
      asCoordinator('POST', `/activity/${activity.id}/assign`, { volunteer_id });
    assert.equal((await assign(MISSING_ID)).status, 404);
    assert.equal((await assign(volunteer.id)).status, 200);
  });

  it('shows the volunteers only to coordinators', async () => {
    const activity = await createActivity();
    await asCoordinator('POST', `/activity/${activity.id}/assign`, { volunteer_id: volunteer.id });
    const find = ({ data }) => data.activities.find((a) => a.id === activity.id);

    assert.equal(find(await asCoordinator('GET', '/activity?page_size=100')).volunteers[0].email, volunteer.email);
    const seenByVolunteer = find(await asVolunteer('GET', '/activity?page_size=100'));
    assert.equal(seenByVolunteer.volunteers, undefined);
    assert.equal(seenByVolunteer.total_volunteers, 1);
  });
});

describe('worklogs', () => {
  const create = (body) => asVolunteer('POST', '/worklog/create', { week_start: '2026-12-21', hours: 2, notes: 'n', ...body });
  const review = (id, status) => asCoordinator('PATCH', `/worklog/${id}/status`, { status });
  const assign = (activity, person) =>
    asCoordinator('POST', `/activity/${activity.id}/assign`, { volunteer_id: person.id });
  const find = async (id) => (await asVolunteer('GET', '/worklog/me?page_size=100')).data.worklog.find((w) => w.id === id);

  it('locks approved entries for their owner', async () => {
    const { id } = (await create()).data.worklog;
    await review(id, 'approved');
    assert.equal((await asVolunteer('PUT', `/worklog/${id}`, { hours: 100 })).status, 409);
    assert.equal((await asVolunteer('DELETE', `/worklog/${id}`)).status, 409);
    assert.equal((await find(id)).hours, 2);
  });

  it('sends a corrected rejected entry back for review', async () => {
    const { id } = (await create()).data.worklog;
    await review(id, 'rejected');
    assert.equal((await asVolunteer('PUT', `/worklog/${id}`, { hours: 3 })).status, 200);
    assert.equal((await find(id)).status, 'pending');
  });

  it('keeps or removes the activity as requested', async () => {
    const activity = await createActivity();
    await assign(activity, volunteer);
    const { id } = (await create({ activity: { id: activity.id } })).data.worklog;
    await asVolunteer('PUT', `/worklog/${id}`, { hours: 3 });
    assert.equal((await find(id)).activity.id, activity.id);
    await asVolunteer('PUT', `/worklog/${id}`, { activity: null });
    assert.equal((await find(id)).activity, null);
  });

  it('lists the pending entries of every user, oldest first', async () => {
    const mine = async () => {
      const { status, data } = await asCoordinator('GET', '/worklog/pending?page_size=100');
      assert.equal(status, 200);
      assert.ok(data.worklog.every((w) => w.status === 'pending'));
      return data.worklog.filter((w) => [recent, old].includes(w.id));
    };
    const activity = await createActivity();
    await assign(activity, volunteer);
    const recent = (await create({ week_start: '2026-12-14', activity: { id: activity.id } })).data.worklog.id;
    const other = await createSession();
    const old = (await request('POST', '/worklog/create', {
      token: other.token,
      body: { week_start: '2026-11-02', hours: 4 },
    })).data.worklog.id;

    const listed = await mine();
    assert.deepEqual(listed.map((w) => w.id), [old, recent]);
    assert.deepEqual(listed[0].user, { id: other.id, name: 'Test VOLUNTEER' }, 'only the id and the name');
    assert.equal(listed[1].activity.title, 'Activity');

    await review(old, 'approved');
    await review(recent, 'rejected');
    assert.deepEqual(await mine(), []);
  });

  it('protects the entries of other users and validates the data', async () => {
    const { id } = (await create()).data.worklog;
    const other = await createSession();
    assert.equal((await request('PUT', `/worklog/${id}`, { token: other.token, body: { hours: 1 } })).status, 403);
    assert.equal((await request('DELETE', `/worklog/${id}`, { token: other.token })).status, 403);
    assert.equal((await create({ week_start: 'nope' })).status, 400);
    assert.equal((await create({ hours: 0 })).status, 400);
    assert.equal((await create({ activity: { id: MISSING_ID } })).status, 404);
  });

  it('stores the Monday of the week and rejects future weeks', async () => {
    for (const day of ['2026-10-05', '2026-10-08', '2026-10-11']) {
      const { status, data } = await create({ week_start: day, hours: 1 });
      assert.equal(status, 201);
      assert.equal(data.worklog.week_start, '2026-10-05');
    }
    const { id } = (await create({ week_start: currentWeekStart(), hours: 1 })).data.worklog;
    for (const response of [
      await create({ week_start: '2099-01-05' }),
      await asVolunteer('PUT', `/worklog/${id}`, { week_start: '2099-01-05' }),
    ]) {
      assert.equal(response.status, 400);
      assert.match(JSON.stringify(response.data.error), /future week/);
    }
  });

  it('opens the week on Monday in every time zone', () => {
    assert.equal(weekStartOf('2027-01-01'), '2026-12-28');
    assert.equal(currentWeekStart(Date.parse('2026-12-27T09:59:00Z')), '2026-12-21');
    assert.equal(currentWeekStart(Date.parse('2026-12-27T10:00:00Z')), '2026-12-28');
  });

  it('only accepts activities the person is assigned to', async () => {
    const activity = await createActivity();
    const withActivity = { activity: { id: activity.id }, hours: 1 };
    assert.equal((await create(withActivity)).status, 403);
    const { id } = (await create({ hours: 1 })).data.worklog;
    assert.equal((await asVolunteer('PUT', `/worklog/${id}`, withActivity)).status, 403);
    assert.equal((await asCoordinator('PUT', `/worklog/${id}`, withActivity)).status, 403, 'the owner is who counts');

    await assign(activity, volunteer);
    assert.equal((await asVolunteer('PUT', `/worklog/${id}`, withActivity)).status, 200);
    await asCoordinator('POST', `/activity/${activity.id}/unassign`, { volunteer_id: volunteer.id });
    assert.equal((await asVolunteer('PUT', `/worklog/${id}`, { ...withActivity, hours: 2 })).status, 200);
    assert.equal((await create(withActivity)).status, 403);
  });

  it('limits each person to 40 hours per week, without the rejected ones', async () => {
    const person = await createSession();
    const log = (hours, week_start = '2026-11-16') =>
      request('POST', '/worklog/create', { token: person.token, body: { week_start, hours } });
    const edit = (id, body) => request('PUT', `/worklog/${id}`, { token: person.token, body });

    const first = (await log(30)).data.worklog.id;
    const over = await log(10.5, '2026-11-22');
    assert.equal(over.status, 409);
    assert.match(over.data.error, /40 hours per week: 10 left in the week of 2026-11-16/);
    const second = (await log(10, '2026-11-18')).data.worklog.id;
    const nextWeek = (await log(40, '2026-11-23')).data.worklog.id;

    assert.equal((await edit(second, { hours: 11 })).status, 409);
    assert.equal((await edit(nextWeek, { week_start: '2026-11-20' })).status, 409);
    assert.equal((await edit(second, { hours: 9, notes: 'less' })).status, 200);

    // A rejected entry frees its hours, and needs room to come back
    await review(first, 'rejected');
    const third = (await log(31)).data.worklog.id;
    assert.equal((await review(first, 'approved')).status, 409);
    assert.equal((await edit(first, { notes: 'again' })).status, 409);
    await request('DELETE', `/worklog/${third}`, { token: person.token });
    assert.equal((await review(first, 'approved')).status, 200);
  });

  it('keeps the limit when several entries arrive at once', async () => {
    const person = await createSession();
    const responses = await Promise.all(Array.from({ length: 5 }, () =>
      request('POST', '/worklog/create', { token: person.token, body: { week_start: '2026-11-16', hours: 15 } })));
    assert.deepEqual(responses.map((r) => r.status).sort(), [201, 201, 409, 409, 409]);
  });

  it('lets a week that was already over the limit be corrected', async () => {
    const person = await createSession();
    const [entry] = await WorkLog.bulkCreate([
      { user_id: person.id, week_start: '2026-11-16', hours: 50 },
      { user_id: person.id, week_start: '2026-11-16', hours: 20 },
    ]);
    const edit = (body) => request('PUT', `/worklog/${entry.id}`, { token: person.token, body });
    assert.equal((await edit({ hours: 50, notes: 'same' })).status, 200);
    assert.equal((await edit({ hours: 30 })).status, 200);
    assert.equal((await edit({ hours: 31 })).status, 409);
    assert.equal((await review(entry.id, 'approved')).status, 200);
  });

  it('lets coordinators review their own hours', async () => {
    const { id } = (await asCoordinator('POST', '/worklog/create', { week_start: '2026-11-16', hours: 2 })).data.worklog;
    assert.equal((await review(id, 'approved')).status, 200);
    assert.equal((await review(MISSING_ID, 'approved')).status, 404);
  });
});

describe('users and skills', () => {
  const createSkill = async (name = randomUUID()) => asCoordinator('POST', '/skill/create', { name });

  it('stores skills and counts hours without the rejected ones', async () => {
    const user = await createSession();
    const skill = (await createSkill()).data.skill;
    const update = (body) => asCoordinator('PUT', `/users/${user.id}`, body);
    await update({ city: 'Bilbao', skills: [skill.id] });

    for (const [hours, status] of [[2, 'approved'], [2, 'pending'], [5, 'rejected']]) {
      const { data } = await request('POST', '/worklog/create', {
        token: user.token,
        body: { week_start: '2026-12-21', hours },
      });
      await asCoordinator('PATCH', `/worklog/${data.worklog.id}/status`, { status });
    }

    const listed = (await asCoordinator('GET', '/users?page_size=100')).data.users.find((u) => u.id === user.id);
    assert.equal(listed.city, 'Bilbao');
    assert.deepEqual(listed.skills, [{ id: skill.id, name: skill.name }]);
    assert.equal(listed.totalWorkHours, 4);

    await update({ city: 'Madrid' });
    const me = await request('GET', '/auth/me', { token: user.token });
    assert.equal(me.data.user.skills.length, 1, 'omitting skills must keep them');
  });

  it('lets users edit their own profile but not their role', async () => {
    const user = await createSession();
    const { status } = await request('PUT', '/users/me', {
      token: user.token,
      body: { name: 'Renamed', role: 'COORDINATOR', email: h.uniqueEmail(), is_active: false },
    });
    assert.equal(status, 200);
    const { data } = await request('GET', '/auth/me', { token: user.token });
    assert.deepEqual([data.user.name, data.user.role, data.user.is_active], ['Renamed', 'VOLUNTEER', true]);
    assert.equal(data.user.email, user.email);
  });

  it('lets coordinators change the role, closing the sessions of that user', async () => {
    const user = await createSession();
    const update = (body) => asCoordinator('PUT', `/users/${user.id}`, body);
    const refresh = () => request('POST', '/auth/refresh', { body: { refresh_token: user.refreshToken } });

    assert.equal((await update({ role: 'ADMIN' })).status, 400);
    assert.equal((await update({ role: 'COORDINATOR' })).data.user.role, 'COORDINATOR');
    assert.equal((await request('GET', '/users', { token: user.token })).status, 200);
    assert.equal((await refresh()).status, 401);

    await update({ role: 'VOLUNTEER' });
    assert.equal((await request('GET', '/users', { token: user.token })).status, 403);
  });

  it('keeps the sessions when email and role are sent unchanged', async () => {
    const user = await createSession();
    const body = { name: 'Same', email: user.email.toUpperCase(), role: 'VOLUNTEER' };
    assert.equal((await asCoordinator('PUT', `/users/${user.id}`, body)).status, 200);
    const { status } = await request('POST', '/auth/refresh', { body: { refresh_token: user.refreshToken } });
    assert.equal(status, 200);
  });

  it('lets coordinators change the email, which is unique, and cancels old reset links', async () => {
    const user = await createSession();
    const update = (email) => asCoordinator('PUT', `/users/${user.id}`, { email });
    const resetToken = await createPasswordResetToken(user.id);

    assert.equal((await update(volunteer.email)).status, 409);
    assert.equal((await update('nope')).status, 400);
    assert.equal((await h.login(user.email)).status, 200, 'a rejected change must not alter the account');

    const email = h.uniqueEmail();
    assert.equal((await update(email)).data.user.email, email);
    assert.equal((await h.login(user.email)).status, 401);
    assert.equal((await h.login(email)).status, 200);
    const reset = await request('POST', '/auth/reset-password', {
      body: { token: resetToken, new_password: 'An0ther-pass!' },
    });
    assert.equal(reset.status, 400);
    assert.equal((await h.login(email)).status, 200, 'the password must be the same');
  });

  it('does not let coordinators change their own email, role or status', async () => {
    for (const id of [coordinator.id, coordinator.id.toUpperCase()]) {
      assert.equal((await asCoordinator('PUT', `/users/${id}`, { role: 'VOLUNTEER' })).status, 409);
      assert.equal((await asCoordinator('PUT', `/users/${id}`, { email: h.uniqueEmail() })).status, 409);
      assert.equal((await asCoordinator('PATCH', `/users/${id}/toggle-status`)).status, 409);
    }
    const { status } = await asCoordinator('PUT', `/users/${coordinator.id}`, {
      city: 'Lugo', email: coordinator.email, role: 'COORDINATOR',
    });
    assert.equal(status, 200, 'the rest of their profile is still editable');
  });

  it('keeps skill names unique and answers 404 for missing ones', async () => {
    const name = randomUUID();
    const { id } = (await createSkill(name)).data.skill;
    assert.equal((await createSkill(name.toUpperCase())).status, 409);
    assert.equal((await asCoordinator('PUT', `/skill/update/${id}`, { name: name.toUpperCase() })).status, 200);
    const { status } = await asCoordinator('POST', `/skill/${MISSING_ID}/unassign`, { volunteer_id: volunteer.id });
    assert.equal(status, 404);
  });
});

describe('notifications', () => {
  it('reaches one user, who can mark it as read', async () => {
    const message = randomUUID();
    const sent = await asCoordinator('POST', '/notification/send', { message, receiver_id: volunteer.id });
    assert.equal(sent.status, 201);

    const find = async () => (await asVolunteer('GET', '/notification')).data.data.find((n) => n.message === message);
    const { id, sender_name: sender } = await find();
    assert.equal(sender, 'Test COORDINATOR');
    assert.equal((await asCoordinator('PATCH', `/notification/${id}/read`)).status, 404);
    assert.equal((await asVolunteer('PATCH', `/notification/${id}/read`)).status, 200);
    assert.equal((await find()).is_read, true);
  });

  it('reaches every active volunteer and rejects unknown receivers', async () => {
    const message = randomUUID();
    assert.equal((await asCoordinator('POST', '/notification/send', { message })).data.broadcast, true);
    const { data } = await asVolunteer('GET', '/notification');
    assert.ok(data.data.some((n) => n.message === message));

    const unknown = await asCoordinator('POST', '/notification/send', { message, receiver_id: MISSING_ID });
    assert.equal(unknown.status, 404);
  });
});

describe('documents', () => {
  const upload = (fields = {}, folder = 'docs', type = 'text/plain', content = 'content', token = coordinator.token) => {
    const form = new FormData();
    Object.entries(fields).forEach(([key, value]) => form.append(key, value));
    form.append('file', new Blob([content], { type }), 'informe año.txt');
    return request('POST', `/document/upload?folder=${encodeURIComponent(folder)}`, { token, form });
  };
  const uploadAsLegal = (fields) => upload(fields, 'docs', 'text/plain', 'content', legal.token);
  const listedFor = async (as, id) => (await as('GET', '/document?page_size=100')).data.documents.some((d) => d.id === id);
  const storedFiles = () =>
    fs.readdirSync(process.env.PIVOT, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length;

  it('uploads, downloads, counts and deletes', async () => {
    const category = await Category.create({ name: randomUUID() });
    const before = storedFiles();
    const { status, data } = await upload({ title: 'Guía €', category_id: category.id, resource_type_id: '', tags: '["a"]' });
    assert.equal(status, 201);
    assert.equal(data.document.filename, 'Guía €.txt');
    assert.equal(data.document.storage_path, undefined);
    assert.equal(storedFiles(), before + 1);

    const url = `/document/${data.document.id}`;
    await asVolunteer('GET', `${url}/download?preview=true`);
    const download = await asVolunteer('GET', `${url}/download`);
    assert.equal(download.data, 'content');
    assert.match(download.headers.get('content-disposition'), /^attachment;.*filename\*=UTF-8''Gu%C3%ADa%20%E2%82%AC\.txt/);

    const listed = (await asVolunteer('GET', '/document?page_size=100')).data.documents.find((d) => d.id === data.document.id);
    assert.equal(listed.storage_path, undefined);
    assert.equal(listed.downloads, 1);

    assert.equal((await asCoordinator('DELETE', url)).status, 200);
    assert.equal(storedFiles(), before);
    assert.equal((await asVolunteer('GET', `${url}/download`)).status, 404);
  });

  it('keeps the original name, accents included, when there is no title', async () => {
    assert.equal((await upload()).data.document.filename, 'informe año.txt');
  });

  it('never writes outside the uploads folder', async () => {
    const parent = path.dirname(process.env.PIVOT);
    for (const folder of ['../escape', '..', 'a/b', '..\\escape', 'C:']) {
      assert.equal((await upload({}, folder)).status, 400);
    }
    assert.equal(fs.existsSync(path.join(parent, 'escape')), false);
  });

  it('rejects invalid data without leaving files behind', async () => {
    const before = storedFiles();
    assert.equal((await upload({ tags: 'not json' })).status, 400);
    assert.equal((await upload({ category_id: MISSING_ID })).status, 400);
    assert.equal((await upload({}, 'docs', 'text/html')).status, 400);
    assert.equal((await asCoordinator('POST', '/document/upload')).status, 400);
    assert.equal(storedFiles(), before);
  });

  it('rejects content that does not match the declared type', async () => {
    const before = storedFiles();
    const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    for (const [type, content] of [
      ['application/pdf', '<script>alert(1)</script>'],
      ['image/png', 'GIF89a'],
      ['text/plain', Buffer.from([0x4d, 0x5a, 0x00, 0x01])],
      [docx, 'plain text'],
    ]) {
      assert.equal((await upload({}, 'docs', type, content)).status, 400, type);
    }
    assert.equal(storedFiles(), before);

    assert.equal((await upload({}, 'docs', 'application/pdf', '%PDF-1.7')).status, 201);
    assert.equal((await upload({}, 'docs', docx, Buffer.from([0x50, 0x4b, 0x03, 0x04]))).status, 201);
  });

  it('shows restricted documents only to coordinators and legal', async () => {
    const { status, data } = await upload({ restricted: 'true' });
    assert.equal(status, 201);
    assert.equal(data.document.restricted, true);
    const { id } = data.document;

    for (const as of [asCoordinator, asLegal]) {
      assert.equal(await listedFor(as, id), true);
      assert.equal((await as('GET', `/document/${id}/download`)).data, 'content');
    }
    assert.equal(await listedFor(asVolunteer, id), false);
    const missing = await asVolunteer('GET', `/document/${MISSING_ID}/download`);
    for (const query of ['', '?preview=true']) {
      const hidden = await asVolunteer('GET', `/document/${id}/download${query}`);
      assert.deepEqual([hidden.status, hidden.data], [missing.status, missing.data]);
    }
  });

  it('keeps documents visible to everyone unless they are restricted', async () => {
    const { data } = await upload();
    assert.equal(data.document.restricted, false);
    assert.equal(await listedFor(asVolunteer, data.document.id), true);
    assert.equal((await upload({ restricted: 'yes' })).status, 400);
  });

  it('lets legal upload restricted documents only', async () => {
    const before = storedFiles();
    assert.equal((await uploadAsLegal({ restricted: 'false' })).status, 403);
    assert.equal(storedFiles(), before);

    for (const fields of [{}, { restricted: 'true' }]) {
      const { status, data } = await uploadAsLegal(fields);
      assert.equal(status, 201);
      assert.equal(data.document.restricted, true);
      assert.equal(data.document.user_id, legal.id);
    }
  });

  it('lets legal delete only the restricted documents it uploaded', async () => {
    const own = (await uploadAsLegal()).data.document.id;
    const shared = (await uploadAsLegal()).data.document.id;
    const foreign = (await upload({ restricted: 'true' })).data.document.id;
    assert.equal((await asCoordinator('PATCH', `/document/${shared}`, { restricted: false })).status, 200);

    assert.equal((await asLegal('DELETE', `/document/${foreign}`)).status, 403);
    assert.equal((await asLegal('DELETE', `/document/${shared}`)).status, 403);
    assert.equal((await asLegal('DELETE', `/document/${MISSING_ID}`)).status, 404);
    assert.equal((await asLegal('DELETE', `/document/${own}`)).status, 200);
    assert.equal((await asCoordinator('DELETE', `/document/${shared}`)).status, 200);
  });

  it('lets coordinators change the restriction, with immediate effect', async () => {
    const { id } = (await upload()).data.document;
    const { status, data } = await asCoordinator('PATCH', `/document/${id}`, { restricted: true });
    assert.equal(status, 200);
    assert.equal(data.document.restricted, true);
    assert.equal(data.document.storage_path, undefined);
    assert.equal((await asVolunteer('GET', `/document/${id}/download`)).status, 404);

    await asCoordinator('PATCH', `/document/${id}`, { restricted: false });
    assert.equal((await asVolunteer('GET', `/document/${id}/download`)).status, 200);

    assert.equal((await asCoordinator('PATCH', `/document/${id}`, { restricted: 'true' })).status, 400);
    assert.equal((await asCoordinator('PATCH', `/document/${MISSING_ID}`, { restricted: true })).status, 404);
  });

  it('answers 502 when the file no longer exists', async () => {
    const { data } = await upload({}, 'lost');
    fs.rmSync(path.join(process.env.PIVOT, 'lost'), { recursive: true });
    assert.equal((await asVolunteer('GET', `/document/${data.document.id}/download`)).status, 502);
  });
});

describe('preferences and dashboard', () => {
  it('stores partial preferences', async () => {
    const url = '/users/me/preferences';
    assert.deepEqual((await asLegal('GET', url)).data.preferences, {
      email_notifications: true, language: 'auto', date_format: 'auto',
    });
    await asLegal('PUT', url, { language: 'es' });
    const changed = await asLegal('PUT', url, { date_format: 'DD/MM/YYYY', email_notifications: false, timezone: 'UTC' });
    const expected = { email_notifications: false, language: 'es', date_format: 'DD/MM/YYYY' };
    assert.deepEqual(changed.data.preferences, expected);
    assert.deepEqual((await asLegal('GET', url)).data.preferences, expected);
    for (const body of [{ language: 'fr' }, { date_format: 'YY' }, { email_notifications: 'no' }]) {
      assert.equal((await asLegal('PUT', url, body)).status, 400);
    }
  });

  it('counts the hours of the current month', async () => {
    const stats = async () => (await asVolunteer('GET', '/dashboard/stats')).data;
    const before = await stats();
    const now = new Date();
    const week_start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    // Straight to the table: the first of the month is not always a Monday
    await WorkLog.create({ user_id: volunteer.id, week_start, hours: 1.5 });
    assert.equal((await stats()).hoursThisMonth, Math.round((before.hoursThisMonth + 1.5) * 10) / 10);
  });
});
