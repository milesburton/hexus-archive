import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { AVATAR_MAX_BYTES, checkAvatar, imageInfo } from '../src/avatars.ts';
import { createThread, findUserByName } from '../src/repo.ts';
import { validateProfile } from '../src/routes/profile.ts';
import { type Agent, addUser, csrfFrom, loginAs, makeApp, post } from './helpers.ts';

const png = (w: number, h: number, extra = 40): Buffer => {
  const head = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  const size = Buffer.alloc(8);
  size.writeUInt32BE(w, 0);
  size.writeUInt32BE(h, 4);
  return Buffer.concat([head, Buffer.from('IHDR', 'latin1'), size, Buffer.alloc(extra)]);
};

const gif = (w: number, h: number): Buffer => {
  const size = Buffer.alloc(4);
  size.writeUInt16LE(w, 0);
  size.writeUInt16LE(h, 2);
  return Buffer.concat([Buffer.from('GIF89a', 'latin1'), size, Buffer.alloc(20)]);
};

const jpeg = (w: number, h: number): Buffer => {
  const app0 = Buffer.from([
    0xff,
    0xe0,
    0x00,
    0x10,
    ...Buffer.from('JFIF\0', 'latin1'),
    1,
    1,
    0,
    0,
    1,
    0,
    1,
    0,
    0,
  ]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 3]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.alloc(20)]);
};

describe('avatar images', () => {
  it('read the type and size of PNG, GIF and JPEG headers', () => {
    expect(imageInfo(png(80, 60))).toEqual({ mime: 'image/png', width: 80, height: 60 });
    expect(imageInfo(gif(100, 100))).toEqual({ mime: 'image/gif', width: 100, height: 100 });
    expect(imageInfo(jpeg(120, 90))).toEqual({ mime: 'image/jpeg', width: 120, height: 90 });
  });

  it('refuse other files, including SVG', () => {
    expect(imageInfo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'))).toBeNull();
    expect(imageInfo(Buffer.from('not a picture at all'))).toBeNull();
    expect(checkAvatar(Buffer.from('<svg/>'))).toMatchObject({ ok: false });
  });

  it('refuse pictures that are too big in bytes or pixels', () => {
    expect(checkAvatar(png(201, 50))).toMatchObject({
      ok: false,
      error: expect.stringContaining('200 by 200'),
    });
    expect(checkAvatar(png(50, 50, AVATAR_MAX_BYTES))).toMatchObject({
      ok: false,
      error: expect.stringContaining('100 KB'),
    });
    expect(checkAvatar(Buffer.alloc(0))).toMatchObject({ ok: false });
    expect(checkAvatar(png(80, 80))).toMatchObject({ ok: true });
  });
});

describe('profile limits', () => {
  const ok = { location: 'Leeds', about: '', signature: 'Q6600 @ 3.6 GHz' };

  it('accept a normal profile and refuse long fields', () => {
    expect(validateProfile(ok)).toBeNull();
    expect(validateProfile({ ...ok, location: 'x'.repeat(51) })).toContain('location');
    expect(validateProfile({ ...ok, about: 'x'.repeat(1001) })).toContain('about you');
    expect(validateProfile({ ...ok, signature: 'x'.repeat(301) })).toContain('signature');
    expect(validateProfile({ ...ok, signature: 'a\nb\nc\nd\ne' })).toContain('4 lines');
  });
});

const upload = async (agent: Agent, file: Buffer, name = 'me.png') => {
  const csrf = csrfFrom((await agent.get('/account/profile')).text);
  return agent.post(`/account/profile/avatar?_csrf=${encodeURIComponent(csrf)}`).attach('avatar', file, name);
};

describe('profiles', () => {
  it('save location, about and signature, and show them on posts and the profile', async () => {
    const { db, app } = makeApp();
    await addUser(db, 'alice');
    const agent = await loginAs(app, 'alice');
    const res = await post(
      agent,
      '/account/profile',
      {
        location: '  Leeds  ',
        about: 'Overclocker since 2004',
        signature: 'E6600 <b>at</b> 3.4\r\nWatercooled',
      },
      '/account/profile',
    );
    expect(res.status).toBe(303);
    const alice = findUserByName(db, 'alice');
    expect(alice).toMatchObject({ location: 'Leeds', signature: 'E6600 <b>at</b> 3.4\nWatercooled' });
    if (!alice) throw new Error('no alice');

    const threadId = createThread(db, { forumId: 1, title: 'My rig', body: 'Look', user: alice });
    const thread = (await request(app).get(`/thread/${threadId}`)).text;
    expect(thread).toContain('<dt>Location</dt><dd>Leeds</dd>');
    expect(thread).toContain('E6600 &lt;b&gt;at&lt;/b&gt; 3.4');
    const profile = (await request(app).get(`/member/${alice.id}`)).text;
    expect(profile).toContain('Overclocker since 2004');
  });

  it('refuse a signature that is too long and keep what was typed', async () => {
    const { db, app } = makeApp();
    await addUser(db, 'alice');
    const agent = await loginAs(app, 'alice');
    const res = await post(agent, '/account/profile', { signature: 'x'.repeat(301) }, '/account/profile');
    expect(res.status).toBe(400);
    expect(res.text).toContain('Keep your signature to 300 characters');
  });

  it('upload, serve and remove an avatar', async () => {
    const { db, app } = makeApp();
    await addUser(db, 'alice');
    const agent = await loginAs(app, 'alice');
    const picture = png(80, 80);
    expect((await upload(agent, picture)).status).toBe(303);
    const alice = findUserByName(db, 'alice');
    if (!alice?.avatar_at) throw new Error('no avatar saved');

    const served = await request(app).get(`/avatar/u/${alice.id}`);
    expect(served.type).toBe('image/png');
    expect(served.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(served.body as Buffer)).toEqual(picture);
    expect((await agent.get('/')).text).toContain(`/avatar/u/${alice.id}?v=${alice.avatar_at}`);

    expect((await post(agent, '/account/profile/avatar/delete', {}, '/account/profile')).status).toBe(303);
    expect((await request(app).get(`/avatar/u/${alice.id}`)).status).toBe(404);
  });

  it('refuse non-images and uploads without the form token', async () => {
    const { db, app } = makeApp();
    await addUser(db, 'alice');
    const agent = await loginAs(app, 'alice');
    const bad = await upload(agent, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'x.svg');
    expect(bad.status).toBe(400);
    expect(bad.text).toContain('PNG, JPEG or GIF');
    const noToken = await agent.post('/account/profile/avatar').attach('avatar', png(10, 10), 'a.png');
    expect(noToken.status).toBe(403);
    expect(findUserByName(db, 'alice')?.avatar_at).toBeNull();
  });

  it('needs a login', async () => {
    const { app } = makeApp();
    expect((await request(app).get('/account/profile')).status).toBe(303);
  });
});
