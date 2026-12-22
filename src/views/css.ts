/*
 * The period look: a mid-2000s enthusiast forum in our own colours (navy, steel blue and amber).
 * Every text colour pair here is listed in test/contrast.test.ts. docs/.../guides/look-and-feel.md explains the design.
 */
export const CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html { font-size: 100%; }
  body { font-family: Verdana, Tahoma, Arial, sans-serif; font-size: 0.8125rem; line-height: 1.5; color: #1b2b3c;
    background: #0f2238 url(/mosaic.jpg) center / cover no-repeat fixed; min-height: 100vh; }
  a { color: #1b4f8a; text-decoration: underline; text-underline-offset: 2px; }
  a:hover { color: #b34700; }
  :focus-visible { outline: 3px solid #ffbf47; outline-offset: 2px; box-shadow: 0 0 0 5px #0b0c0c; }
  .visually-hidden { position: absolute !important; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

  .skip-link { position: absolute; left: 8px; top: -60px; background: #ffbf47; color: #0b0c0c; padding: 8px 14px; font-weight: bold; z-index: 10; }
  .skip-link:focus { top: 8px; }

  #page { max-width: 1040px; margin: 12px auto; background: #eef2f6; border: 1px solid #0f2238;
    box-shadow: 0 0 12px rgba(0,0,0,.35); display: flex; flex-direction: column; min-height: calc(100vh - 24px); }

  #header { background: linear-gradient(to bottom, #16324f, #0f2238); border-bottom: 1px solid #000;
    display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; padding: 10px 14px; }
  .logo { display: flex; align-items: center; gap: 10px; text-decoration: none; color: #fff; }
  .logo:hover { color: #fff; }
  .logo-text { display: flex; flex-direction: column; }
  .logo-name { font-family: "Trebuchet MS", Verdana, sans-serif; font-size: 1.75rem; font-weight: bold; font-style: italic;
    letter-spacing: -1px; line-height: 1.1; color: #fff; text-shadow: 1px 1px 0 #000; }
  .logo-tagline { font-size: 0.75rem; color: #c5d3e2; }
  .header-user { color: #dfe8f2; font-size: 0.8125rem; }
  .header-user a { color: #ffb347; }
  .welcome { display: flex; gap: 8px; align-items: center; }
  .welcome-avatar { border: 1px solid #8a9bb0; background: #eef2f6; }
  .welcome-links { font-size: 0.75rem; }
  .link-button { background: none; border: none; padding: 0; font: inherit; color: #ffb347; text-decoration: underline; cursor: pointer; }
  .quick-login { display: grid; grid-template-columns: auto auto; gap: 3px 6px; align-items: center; font-size: 0.75rem; }
  .quick-login label { text-align: right; color: #dfe8f2; }
  .ql-links { display: none; }
  #header .quick-login input { width: 140px; padding: 2px 4px; font-size: 0.75rem; border: 1px solid #8a9bb0; }
  .quick-login .btn-small { justify-self: start; grid-column: 2; }
  .ql-register { grid-column: 2; }

  #navbar { background: linear-gradient(to bottom, #3a6598, #264a75); border-top: 1px solid #5d86b5; border-bottom: 1px solid #0f2238;
    display: flex; flex-wrap: wrap; align-items: center; padding: 0 10px; }
  #navbar ul { list-style: none; display: flex; flex-wrap: wrap; }
  .navtab { display: inline-block; padding: 7px 14px; color: #fff; font-size: 0.8125rem; font-weight: bold;
    border-right: 1px solid #1d3d5e; border-left: 1px solid #5d86b5; text-decoration: none; }
  .navtab:hover { background: #1d3d5e; color: #fff; }
  .navtab[aria-current="page"] { background: #eef2f6; color: #1b2b3c; border-color: #eef2f6; }
  .nav-search { margin-left: auto; display: flex; align-items: center; gap: 4px; padding: 4px 0; }
  .nav-search input { padding: 3px 6px; font-size: 0.75rem; border: 1px solid #0f2238; width: 170px; }
  .nav-search button { padding: 3px 10px; background: linear-gradient(to bottom, #b34700, #8f3900); color: #fff; border: 1px solid #5e2600; font-size: 0.75rem; font-weight: bold; cursor: pointer; }

  #breadcrumb { margin: 10px 10px 0; background: #f5f7fa; border: 1px solid #8a9bb0; padding: 6px 10px; }
  #breadcrumb ol { font-size: 0.8125rem; list-style: none; display: flex; flex-wrap: wrap; }
  #breadcrumb li + li::before { content: "»"; margin: 0 6px; color: #4a5866; }
  #breadcrumb li:last-child { font-weight: bold; }

  #main { flex: 1 0 auto; padding: 10px; }

  .block { background: #f5f7fa; border: 1px solid #264a75; margin-bottom: 12px; }
  .blockhead { background: linear-gradient(to bottom, #3a6598, #264a75); color: #fff; padding: 5px 8px; font-size: 0.875rem;
    font-weight: bold; display: flex; flex-wrap: wrap; gap: 6px; justify-content: space-between; align-items: center; border-bottom: 1px solid #0f2238; }
  .blockhead a { color: #fff; }
  .blockhead .sub { font-weight: normal; font-size: 0.75rem; }
  .thead { background: linear-gradient(to bottom, #dfe6ee, #c9d4e1); color: #1b2b3c; font-size: 0.75rem; font-weight: bold;
    padding: 4px 8px; border-bottom: 1px solid #8a9bb0; border-top: 1px solid #fff; }
  .panel { padding: 8px 10px; }
  .panel p + p { margin-top: 4px; }
  .actions-row { display: flex; justify-content: flex-end; margin-bottom: 6px; }
  .actions-row .btn { margin-top: 0; }

  table { width: 100%; border-collapse: collapse; }
  th { background: linear-gradient(to bottom, #dfe6ee, #c9d4e1); border: 1px solid #8a9bb0; padding: 4px 6px; font-size: 0.75rem; text-align: left; color: #1b2b3c; }
  td { border: 1px solid #b7c4d3; padding: 6px; vertical-align: middle; }
  tr.alt1 td { background: #f5f7fa; }
  tr.alt2 td { background: #e8eef5; }
  tr.alt1 td.last-col { background: #e8eef5; }
  tr.alt2 td.last-col { background: #f5f7fa; }
  th.num, td.num { text-align: center; width: 70px; }
  .icon-col { width: 40px; text-align: center; }
  .last-col { width: 260px; font-size: 0.75rem; }
  .last-title { font-weight: bold; display: inline-block; max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; vertical-align: bottom; }
  .status-icon { display: block; margin: 0 auto; }
  .online-admin { color: #8f3900; font-weight: bold; }
  .online-moderator { color: #2e6b3a; font-weight: bold; }
  .forum-name, .thread-title { font-weight: bold; font-size: 0.875rem; }
  .threads .thread-title { font-weight: normal; }
  .threads .thread-title.unread { font-weight: bold; }
  .forum-desc, .thread-meta { font-size: 0.75rem; color: #4a5866; margin-top: 1px; }
  .stat-label { display: block; color: #4a5866; font-size: 0.75rem; }
  .badge { color: #fff; font-size: 0.6875rem; font-weight: bold; padding: 1px 5px; border-radius: 2px; margin-right: 4px; }
  .badge-sticky { background: #264a75; }
  .badge-archived { background: #5a6b7d; }
  .legend { list-style: none; display: flex; flex-wrap: wrap; gap: 6px 18px; padding: 8px 10px; font-size: 0.75rem; }
  .legend li { display: flex; align-items: center; gap: 6px; }
  .legend .status-icon { width: 22px; height: 22px; }

  .postbit { border-bottom: 1px solid #264a75; }
  .postbit:last-of-type { border-bottom: none; }
  .postbit .posthead { background: linear-gradient(to bottom, #dfe6ee, #c9d4e1); border-bottom: 1px solid #8a9bb0;
    display: flex; justify-content: space-between; padding: 3px 8px; font-size: 0.75rem; color: #1b2b3c; }
  .postrow { display: flex; }
  .postbit.alt1 .postrow { background: #f5f7fa; }
  .postbit.alt2 .postrow { background: #e8eef5; }
  .userinfo { width: 180px; min-width: 180px; padding: 8px; border-right: 1px solid #b7c4d3; font-size: 0.75rem; }
  .username { font-weight: bold; font-size: 0.875rem; color: #1b4f8a; display: block; }
  .rank { color: #4a5866; }
  .pips { display: flex; gap: 2px; margin: 2px 0 4px; }
  .pip { width: 9px; height: 9px; background: #f0a030; border: 1px solid #a35a00; border-radius: 50%; }
  .avatar { display: block; margin: 6px 0; border: 1px solid #8a9bb0; background: #eef2f6; }
  .userstats { display: grid; grid-template-columns: auto 1fr; gap: 0 6px; color: #4a5866; }
  .userstats dd { color: #1b2b3c; }
  .userrole, .post-count-sm { font-size: 0.75rem; color: #4a5866; }
  .postbody { flex: 1; min-width: 0; padding: 10px 12px; }
  .posthead { display: flex; justify-content: space-between; align-items: baseline; font-size: 0.75rem; color: #4a5866; }
  .postcontent { font-size: 0.8125rem; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
  .archived-note { font-size: 0.75rem; color: #4a5866; font-style: italic; margin-top: 6px; }

  form.stack { padding: 12px; }
  form.stack label, .authform label { display: block; font-size: 0.8125rem; font-weight: bold; color: #1b2b3c; margin: 10px 0 3px; }
  form.stack label:first-child { margin-top: 0; }
  input[type=text], input[type=password], input[type=email], input[type=search], textarea {
    width: 100%; padding: 5px 6px; font-size: 0.875rem; border: 1px solid #5a6b7d; font-family: Verdana, Tahoma, Arial, sans-serif; color: #1b2b3c; background: #fff;
  }
  textarea { height: 160px; resize: vertical; }
  textarea.short { height: 90px; }
  .avatar-edit { display: flex; gap: 14px; align-items: flex-start; }
  .avatar-edit form { margin-bottom: 8px; }
  .signature { margin-top: 12px; padding-top: 6px; border-top: 1px solid #b7c4d3; font-size: 0.75rem; color: #4a5866; white-space: pre-wrap; overflow-wrap: anywhere; max-width: 60ch; }
  .about { padding: 0 12px 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .profile-head { display: flex; gap: 14px; align-items: flex-start; padding: 12px 12px 0; }
  .btn { margin-top: 10px; padding: 5px 16px; background: linear-gradient(to bottom, #b34700, #8f3900); color: #fff; border: 1px solid #5e2600;
    font-size: 0.8125rem; font-weight: bold; cursor: pointer; font-family: Verdana, Tahoma, sans-serif; text-decoration: none; display: inline-block; }
  .btn:hover { background: #8f3900; color: #fff; }
  .hint { font-size: 0.75rem; color: #4a5866; margin-top: 2px; }

  .authform { max-width: 440px; margin: 20px auto; padding: 20px; background: #f5f7fa; border: 1px solid #264a75; }
  .authform h1 { font-size: 1.125rem; margin-bottom: 10px; color: #1b2b3c; }
  .authform p { font-size: 0.8125rem; color: #1b2b3c; margin-top: 12px; }
  .authform h2 { font-size: 1rem; margin-top: 18px; color: #1b2b3c; }
  .qr { margin: 10px 0; }
  .qr svg { display: block; width: 220px; height: 220px; max-width: 100%; }
  .secret code, .recovery-codes code { font-family: Consolas, "Courier New", monospace; font-size: 1rem; color: #1b2b3c; letter-spacing: 0.05em; word-break: break-all; }
  .recovery-codes { columns: 2; margin: 12px 0 0 24px; font-size: 0.875rem; }
  .recovery-codes li { padding: 2px 0; }
  .error { color: #a32900; background: #fff0f0; border-left: 4px solid #a32900; padding: 6px 10px; font-size: 0.8125rem; margin: 6px 0; }

  .notice { padding: 6px 10px; font-size: 0.8125rem; color: #333; background: #fffbe6; border-bottom: 1px solid #e8d000; }
  .empty { padding: 12px; text-align: center; color: #4a5866; }
  .search-bar { padding: 8px 10px; background: #e8eef5; border-bottom: 1px solid #b7c4d3; }
  .search-bar form { display: flex; gap: 6px; }
  .search-bar .btn { margin-top: 0; }
  .tabs ul { list-style: none; display: flex; gap: 2px; margin: 0; padding: 0; }
  .tabs li > a, .tabs li > span { display: inline-block; padding: 5px 12px; font-size: 0.8125rem; font-weight: bold; border: 1px solid #264a75; border-bottom: none; background: #c9d4e1; color: #1b4f8a; }
  .tabs li > span[aria-current="page"] { background: linear-gradient(to bottom, #3a6598, #264a75); color: #fff; }
  .profile-hint { padding: 0 12px 8px; margin: 0; }
  .claimed { font-size: 0.75rem; color: #4a5866; }
  .inline-list { list-style: none; display: flex; flex-wrap: wrap; gap: 4px 12px; padding: 0; margin: 0; }
  .link-list { list-style: none; padding: 6px 10px; margin: 0; }
  .link-list li { padding: 4px 0; border-bottom: 1px solid #c9d4e1; }
  .news-list { list-style: none; margin: 0; padding: 0; }
  .news-item { padding: 8px 12px; border-bottom: 1px solid #c9d4e1; background: #fff; }
  .news-item.alt1 { background: #f5f7fa; }
  .news-title { font-size: 0.9375rem; margin: 0 0 2px; }
  .news-meta { font-size: 0.75rem; color: #4a5866; margin: 0 0 4px; }
  .news-summary { font-size: 0.8125rem; margin: 0 0 4px; }
  .news-links { font-size: 0.75rem; }
  .claim { padding: 8px 10px; }
  .claim summary { cursor: pointer; font-weight: bold; color: #1b4f8a; }
  .claim p { font-size: 0.8125rem; color: #1b2b3c; margin: 8px 0; }
  .claims { list-style: none; padding: 0; margin: 0; }
  .claims blockquote { margin: 6px 0; padding: 6px 10px; border-left: 3px solid #8a9bb0; white-space: pre-wrap; font-size: 0.8125rem; }
  .summary { font-size: 0.8125rem; color: #1b2b3c; padding: 4px 0; }

  #footer { background: linear-gradient(to bottom, #264a75, #1d3d5e); border-top: 1px solid #0f2238; padding: 8px 12px; text-align: center; }
  .footer-links { font-size: 0.75rem; font-weight: bold; color: #c5d3e2; }
  .footer-links a { color: #fff; }
  .footer-small { margin-top: 6px; font-size: 0.6875rem; color: #c5d3e2; }

  @media (max-width: 720px) {
    #page { margin: 0; border: none; min-height: 100vh; }
    .postrow { flex-direction: column; }
    .userinfo { width: auto; min-width: 0; border-right: none; border-bottom: 1px solid #b7c4d3; display: grid;
      grid-template-columns: 48px 1fr; column-gap: 10px; align-items: start; }
    .userinfo .avatar { grid-row: 1 / span 4; grid-column: 1; width: 48px; height: 48px; margin: 0; }
    .userinfo > :not(.avatar) { grid-column: 2; }
    .nav-search { margin-left: 0; width: 100%; }
    .nav-search input { flex: 1; width: auto; }
    .hide-narrow { display: none; }
    .quick-login { display: none; }
    .ql-links { display: block; }
  }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }

  #main:focus { outline: none; }
  h1.blockhead, h2.blockhead, h2.thead, h3.thead { margin: 0; }
  .blockhead-title { font-size: inherit; margin: 0; }
  .results { list-style: none; }
  .category { margin: 14px 0 6px; font-size: 1rem; color: #1b2b3c; }
  .pagination { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; justify-content: flex-end; padding: 0 0 10px; font-size: 0.75rem; }
  .pagination > span { background: linear-gradient(to bottom, #3a6598, #264a75); color: #fff; padding: 3px 8px; border: 1px solid #0f2238; }
  .pagination ul { list-style: none; display: flex; flex-wrap: wrap; gap: 2px; }
  .pagination a, .pagination span[aria-current] { display: inline-block; min-width: 26px; padding: 3px 7px; border: 1px solid #8a9bb0; background: #f5f7fa; text-align: center; text-decoration: none; }
  .pagination span[aria-current] { background: #1b4f8a; color: #fff; border-color: #0f2238; font-weight: bold; }
  .post-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; padding-top: 6px; border-top: 1px dashed #8a9bb0; justify-content: flex-end; }
  .inline-form { display: inline; }
  .btn-small { margin: 0; padding: 2px 8px; font-size: 0.75rem; background: linear-gradient(to bottom, #fff, #dfe6ee); color: #1b2b3c; border: 1px solid #5a6b7d; font-weight: normal; cursor: pointer; font-family: Verdana, Tahoma, sans-serif; text-decoration: none; display: inline-block; }
  .btn-small:hover { background: #dfe6ee; color: #000; }
  .tiles { list-style: none; display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .tile { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
  .tile img { display: block; border: 1px solid #5a6b7d; background: #0f2238; }
  .tile-hidden img { opacity: 0.35; }
  .btn-danger { background: #a32900; color: #fff; border-color: #a32900; }
  .btn-danger:hover { background: #7a1f00; color: #fff; }
  .userinfo .role { justify-self: start; }
  .role { display: inline-block; font-size: 0.6875rem; font-weight: bold; padding: 1px 5px; border-radius: 2px; color: #fff; margin: 2px 0; }
  .role-admin { background: #8f3900; }
  .role-moderator { background: #2e6b3a; }
  .role-legacy { background: #5a6b7d; }
  .mod-tools { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 8px 10px; background: #dfe6ee; border-top: 1px solid #8a9bb0; }
  .mod-tools select { padding: 2px; font-size: 0.75rem; }
  details.report summary { cursor: pointer; font-size: 0.75rem; color: #1b4f8a; text-decoration: underline; }
  details.report form { margin-top: 6px; }
  .postcontent blockquote { margin: 6px 0 6px 4px; padding: 6px 10px; border: 1px inset #b7c4d3; background: #fff; color: #1b2b3c; white-space: pre-wrap; }
  mark { background: #ffe08a; color: #000; }
  .flash { padding: 8px 12px; margin-bottom: 10px; border-left: 4px solid #1f7a1f; background: #eef8ee; color: #143d14; font-size: 0.8125rem; }
  .flash-error { border-left-color: #a32900; background: #fff0f0; color: #6b1b00; }
  .edited { font-size: 0.75rem; color: #4a5866; font-style: italic; margin-top: 8px; }
  .honeypot { position: absolute; left: -10000px; width: 1px; height: 1px; overflow: hidden; }
  dl.profile { display: grid; grid-template-columns: max-content 1fr; gap: 6px 14px; padding: 12px; font-size: 0.8125rem; }
  dl.profile dt { font-weight: bold; }
  .search-form { padding: 10px; display: grid; gap: 8px; background: #e8eef5; border-bottom: 1px solid #c9d4e1; }
  .search-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px 12px; }
  .search-fields label { display: block; font-weight: bold; font-size: 0.8125rem; margin-bottom: 2px; }
  .search-fields input, .search-fields select { width: 100%; box-sizing: border-box; min-height: 28px; }
  .search-options { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; }
  .search-options .btn { margin-top: 0; }
  .search-form .hint { margin: 0; }
  label.check { font-size: 0.8125rem; display: inline-flex; gap: 6px; align-items: center; }
  .member-actions { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
  .member-actions form { margin: 0; }
  .thread-tools { display: flex; gap: 10px; align-items: center; justify-content: flex-end; padding: 4px 10px; font-size: 0.75rem; color: #4a5866; background: #e8eef5; border-bottom: 1px solid #c9d4e1; }
  dl.pm-meta { display: grid; grid-template-columns: max-content 1fr; gap: 2px 12px; font-size: 0.8125rem; background: #e8eef5; border-bottom: 1px solid #c9d4e1; }
  dl.pm-meta dt { font-weight: bold; color: #4a5866; }
  .pm-body { padding: 12px; background: #f5f7fa; }
  .admin-row form { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .admin-row select, .admin-row input[type=text] { width: auto; padding: 4px; font-size: 0.8125rem; }
`;
