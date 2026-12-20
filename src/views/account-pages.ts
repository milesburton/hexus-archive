import { AVATAR_MAX_SIDE } from '../avatars.ts';
import { type Html, html, raw } from '../html.ts';
import type { User } from '../model.ts';
import { isModerator } from '../permissions.ts';
import { PROFILE_LIMITS } from '../repo.ts';
import { userAvatarHref } from './avatar.ts';
import { formError, plural, time } from './components.ts';
import { type Context, csrfField, type PageSpec } from './layout.ts';

const ACCOUNT_CRUMB = { label: 'Your account', href: '/account' } as const;

const codeInput = (id: string, label: string, hint: string): Html => html`
    <label for="${id}">${label}</label>
    <input id="${id}" type="text" name="code" required autocomplete="one-time-code" inputmode="numeric"
      maxlength="20" spellcheck="false" aria-describedby="${id}-hint">
    <p class="hint" id="${id}-hint">${hint}</p>`;

export const twoFactorLoginPage = (ctx: Context, error: string | null = null): PageSpec => ({
  title: 'Two-factor check',
  nav: 'login',
  crumbs: [{ label: 'Log in', href: '/login' }, { label: 'Two-factor check' }],
  body: html`
<div class="authform">
  <h1>Two-factor check</h1>
  <p>Open your authenticator app and enter the 6-digit code for Hexus Archive.</p>
  <form method="post" action="/login/2fa">${csrfField(ctx)}
    ${formError(error)}
    ${codeInput('tf-code', 'Code', 'A 6-digit code, or one of your recovery codes if you have lost your device.')}
    <button class="btn" type="submit">Continue</button>
  </form>
  <p><a href="/login">Start again</a></p>
</div>`,
});

export const accountPage = (user: User, recoveryCodesLeft: number): PageSpec => ({
  title: 'Your account',
  crumbs: [{ label: 'Your account' }],
  body: html`
<div class="authform">
  <h1>Your account</h1>
  <h2>Profile</h2>
  <p><a href="/account/profile">Edit your avatar, location, signature and about you</a></p>
  <h2>Private messages</h2>
  <p><a href="/messages">Your inbox</a> · <a href="/messages/sent">Sent messages</a></p>
  <h2>Password</h2>
  <p><a href="/account/password">Change your password</a></p>
  <h2>Two-factor authentication</h2>
  ${
    user.totp_enabled_at === null
      ? html`<p>Off. ${isModerator(user) ? 'Staff accounts must turn it on.' : 'Turn it on to protect your account if your password is ever stolen.'}</p>
  <p><a href="/account/2fa">Set up two-factor authentication</a></p>`
      : html`<p>On since ${time(user.totp_enabled_at)}. You have ${plural(recoveryCodesLeft, 'unused recovery code')}.</p>
  <p><a href="/account/2fa">Manage two-factor authentication</a></p>`
  }
</div>`,
});

export const changePasswordPage = (ctx: Context, user: User, error: string | null = null): PageSpec => ({
  title: 'Change password',
  crumbs: [ACCOUNT_CRUMB, { label: 'Change password' }],
  body: html`
<div class="authform">
  <h1>Change password</h1>
  ${user.must_change_password ? html`<p>Your password was set by an administrator. Choose your own before you continue.</p>` : ''}
  <form method="post" action="/account/password">${csrfField(ctx)}
    ${formError(error)}
    <input type="text" name="username" value="${user.username}" autocomplete="username" hidden>
    <label for="pw-current">Current password</label>
    <input id="pw-current" type="password" name="current" required autocomplete="current-password">
    <label for="pw-new">New password</label>
    <input id="pw-new" type="password" name="password" minlength="10" required autocomplete="new-password" aria-describedby="pw-new-hint">
    <p class="hint" id="pw-new-hint">At least 10 characters. This signs you out on your other devices.</p>
    <label for="pw-confirm">Confirm new password</label>
    <input id="pw-confirm" type="password" name="confirm" minlength="10" required autocomplete="new-password">
    <button class="btn" type="submit">Change password</button>
  </form>
</div>`,
});

export const twoFactorSetupPage = (
  ctx: Context,
  setup: { readonly qrSvg: string; readonly secret: string; readonly uri: string },
  error: string | null = null,
): PageSpec => ({
  title: 'Set up two-factor authentication',
  crumbs: [ACCOUNT_CRUMB, { label: 'Two-factor authentication' }],
  body: html`
<div class="authform">
  <h1>Set up two-factor authentication</h1>
  <p>Each time you log in you will also need a code from an authenticator app on your phone, such as
    Google Authenticator, Microsoft Authenticator, Aegis or 1Password.</p>
  <h2>1. Add Hexus Archive to your app</h2>
  <p>Scan this QR code with the app:</p>
  <figure class="qr">${raw(setup.qrSvg.replace('<svg ', '<svg role="img" aria-label="QR code for your authenticator app" '))}</figure>
  <p>If you cannot scan it, choose to enter a setup key by hand and type this key (time-based, 6 digits):</p>
  <p class="secret"><code>${setup.secret}</code></p>
  <p class="hint">On this device you can also <a href="${setup.uri}">open the key in your authenticator app</a>.</p>
  <h2>2. Confirm it works</h2>
  <form method="post" action="/account/2fa/enable">${csrfField(ctx)}
    ${formError(error)}
    ${codeInput('tf-setup-code', 'Code from your app', 'The 6-digit code the app shows now.')}
    <label for="tf-setup-password">Your password</label>
    <input id="tf-setup-password" type="password" name="password" required autocomplete="current-password">
    <button class="btn" type="submit">Turn on two-factor authentication</button>
  </form>
</div>`,
});

export const recoveryCodesPage = (codes: readonly string[]): PageSpec => ({
  title: 'Your recovery codes',
  crumbs: [ACCOUNT_CRUMB, { label: 'Recovery codes' }],
  body: html`
<div class="authform">
  <h1>Save your recovery codes</h1>
  <p>Two-factor authentication is on. If you lose your phone, each of these codes lets you log in once
    instead of an app code. <strong>This is the only time they are shown.</strong> Print them or keep them
    in a password manager.</p>
  <ol class="recovery-codes">${codes.map((c) => html`<li><code>${c}</code></li>`)}</ol>
  <p><a class="btn" href="/">I have saved them, continue</a></p>
</div>`,
});

export const twoFactorManagePage = (
  ctx: Context,
  user: User,
  recoveryCodesLeft: number,
  error: string | null = null,
): PageSpec => ({
  title: 'Two-factor authentication',
  crumbs: [ACCOUNT_CRUMB, { label: 'Two-factor authentication' }],
  body: html`
<div class="authform">
  <h1>Two-factor authentication</h1>
  <p>On since ${time(user.totp_enabled_at)}. You have ${plural(recoveryCodesLeft, 'unused recovery code')}.</p>
  ${formError(error)}
  <h2>New recovery codes</h2>
  <p>Replaces all your old recovery codes.</p>
  <form method="post" action="/account/2fa/recovery-codes">${csrfField(ctx)}
    ${codeInput('tf-regen-code', 'Code from your app', 'The 6-digit code the app shows now.')}
    <button class="btn" type="submit">Make new recovery codes</button>
  </form>
  <h2>Turn off</h2>
  ${
    isModerator(user)
      ? html`<p>Staff accounts must keep two-factor authentication on. If you have a new phone, ask
    another administrator to reset it so you can set it up again.</p>`
      : html`<form method="post" action="/account/2fa/disable">${csrfField(ctx)}
    ${codeInput('tf-off-code', 'Code from your app', 'The 6-digit code, or a recovery code.')}
    <label for="tf-off-password">Your password</label>
    <input id="tf-off-password" type="password" name="password" required autocomplete="current-password">
    <button class="btn" type="submit">Turn off two-factor authentication</button>
  </form>`
  }
</div>`,
});

export const profilePage = (ctx: Context, user: User, error: string | null = null): PageSpec => ({
  title: 'Your profile',
  crumbs: [ACCOUNT_CRUMB, { label: 'Your profile' }],
  body: html`
<div class="authform">
  <h1>Your profile</h1>
  ${formError(error)}
  <h2>Avatar</h2>
  <div class="avatar-edit">
    <img class="avatar" src="${userAvatarHref(user)}" alt="Your current avatar" width="80" height="80">
    <div>
      <form method="post" action="/account/profile/avatar?_csrf=${encodeURIComponent(ctx.csrf)}" enctype="multipart/form-data">
        <label for="avatar-file">Upload a picture</label>
        <input id="avatar-file" type="file" name="avatar" accept="image/png,image/jpeg,image/gif" required aria-describedby="avatar-hint">
        <p class="hint" id="avatar-hint">PNG, JPEG or GIF, up to 100 KB and ${AVATAR_MAX_SIDE} by ${AVATAR_MAX_SIDE} pixels. It is shown at 80 by 80.</p>
        <button class="btn" type="submit">Upload avatar</button>
      </form>
      ${
        user.avatar_at !== null
          ? html`<form method="post" action="/account/profile/avatar/delete">${csrfField(ctx)}
        <button class="btn-small" type="submit">Remove avatar</button></form>`
          : html`<p class="hint">You have a generated avatar until you upload one.</p>`
      }
    </div>
  </div>
  <h2>About you</h2>
  <form method="post" action="/account/profile">${csrfField(ctx)}
    <label for="p-location">Location</label>
    <input id="p-location" type="text" name="location" maxlength="${PROFILE_LIMITS.location}" value="${user.location}" aria-describedby="p-location-hint">
    <p class="hint" id="p-location-hint">Shown next to your posts, for example "Leeds". Optional.</p>
    <label for="p-about">About you</label>
    <textarea id="p-about" name="about" maxlength="${PROFILE_LIMITS.about}" aria-describedby="p-about-hint">${user.about}</textarea>
    <p class="hint" id="p-about-hint">Shown on your profile. Up to ${PROFILE_LIMITS.about} characters.</p>
    <label for="p-signature">Signature</label>
    <textarea id="p-signature" class="short" name="signature" maxlength="${PROFILE_LIMITS.signature}" aria-describedby="p-signature-hint">${user.signature}</textarea>
    <p class="hint" id="p-signature-hint">Shown under each of your posts. Up to ${PROFILE_LIMITS.signatureLines} lines and ${PROFILE_LIMITS.signature} characters: your rig, a quote, a link.</p>
    <button class="btn" type="submit">Save profile</button>
  </form>
</div>`,
});
