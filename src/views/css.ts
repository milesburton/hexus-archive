export const CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html { font-size: 100%; }
  body { font-family: Verdana, Arial, sans-serif; font-size: 0.875rem; line-height: 1.5; background: #e8e8e8; color: #222; min-height: 100vh; display: flex; flex-direction: column; }
  a { color: #1f5a8f; text-decoration: underline; text-underline-offset: 2px; }
  a:hover { color: #a32900; }
  :focus-visible { outline: 3px solid #ffbf47; outline-offset: 2px; box-shadow: 0 0 0 5px #0b0c0c; }
  .visually-hidden { position: absolute !important; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

  .skip-link { position: absolute; left: 8px; top: -60px; background: #ffbf47; color: #0b0c0c; padding: 8px 14px; font-weight: bold; z-index: 10; }
  .skip-link:focus { top: 8px; }

  #header { background: #1a1a1a; border-bottom: 3px solid #cc3300; }
  #header-inner { max-width: 1024px; margin: 0 auto; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; padding: 8px 12px; }
  .logo { font-size: 1.5rem; font-weight: bold; color: #fff; letter-spacing: -0.5px; text-decoration: none; }
  .logo:hover { color: #fff; }
  .logo span { color: #ff6633; }
  .logo small { font-size: 0.875rem; font-weight: normal; color: #ddd; letter-spacing: 0; }
  .header-tagline { color: #bbb; font-size: 0.75rem; margin-top: 2px; }
  .header-user { color: #ddd; font-size: 0.8125rem; text-align: right; }
  .header-user a { color: #fff; }
  .header-user strong { color: #fff; }

  #navbar { background: #2a2a2a; border-bottom: 1px solid #444; }
  #navbar-inner { max-width: 1024px; margin: 0 auto; display: flex; flex-wrap: wrap; align-items: center; padding: 0 12px; }
  #navbar ul { list-style: none; display: flex; flex-wrap: wrap; }
  .navtab { display: inline-block; padding: 10px 14px; color: #eee; font-size: 0.8125rem; font-weight: bold; text-transform: uppercase; letter-spacing: .5px; border-right: 1px solid #444; text-decoration: none; }
  .navtab:hover, .navtab[aria-current="page"] { background: #b32d00; color: #fff; }
  .nav-search { margin-left: auto; display: flex; align-items: center; gap: 4px; padding: 6px 0; }
  .nav-search input { padding: 6px 8px; font-size: 0.8125rem; border: 1px solid #888; background: #3a3a3a; color: #fff; width: 180px; }
  .nav-search input::placeholder { color: #ccc; }
  .nav-search button { padding: 6px 12px; background: #b32d00; color: #fff; border: none; font-size: 0.8125rem; cursor: pointer; font-weight: bold; }

  #breadcrumb { background: #f0f0f0; border-bottom: 1px solid #ccc; padding: 6px 0; }
  #breadcrumb ol { max-width: 1024px; margin: 0 auto; padding: 0 12px; font-size: 0.8125rem; color: #444; list-style: none; display: flex; flex-wrap: wrap; }
  #breadcrumb li + li::before { content: "›"; margin: 0 6px; color: #666; }

  #main { flex: 1 0 auto; width: 100%; max-width: 1024px; margin: 12px auto; padding: 0 12px; }

  .block { background: #fff; border: 1px solid #ccc; margin-bottom: 10px; }
  .blockhead { background: linear-gradient(to bottom, #b32d00, #8a1c00); color: #fff; padding: 8px 10px; font-size: 0.9375rem; font-weight: bold; display: flex; flex-wrap: wrap; gap: 6px; justify-content: space-between; align-items: center; }
  .blockhead a { color: #fff; }
  .blockhead .btn-new { background: #fff; color: #8a1c00; padding: 4px 12px; font-size: 0.8125rem; font-weight: bold; border-radius: 2px; text-decoration: none; }
  .blockhead .btn-new:hover { background: #ffe3d9; }
  .blockhead .sub { font-weight: normal; font-size: 0.8125rem; }

  table { width: 100%; border-collapse: collapse; }
  th { background: #d8d8d8; border: 1px solid #bbb; padding: 6px 8px; font-size: 0.8125rem; text-align: left; color: #222; }
  td { border: 1px solid #ddd; padding: 8px; vertical-align: middle; }
  tr.alt1 td { background: #f7f7f7; }
  tr.alt2 td { background: #efefef; }
  tr:hover td { background: #fff3e8; }
  th.num, td.num { text-align: center; }
  .forum-icon { font-size: 1.25rem; margin-right: 8px; vertical-align: middle; }
  .forum-name, .thread-title { font-weight: bold; font-size: 0.9375rem; }
  .forum-desc, .thread-meta { font-size: 0.8125rem; color: #555; margin-top: 2px; }
  .stat-label { display: block; color: #555; font-size: 0.75rem; }
  .badge { color: #fff; font-size: 0.6875rem; font-weight: bold; padding: 1px 5px; border-radius: 2px; margin-right: 4px; }
  .badge-sticky { background: #b32d00; }
  .badge-archived { background: #555; }

  .postbit { display: flex; border-bottom: 1px solid #ddd; }
  .postbit:last-child { border-bottom: none; }
  .postbit.alt1 { background: #f9f9f9; }
  .postbit.alt2 { background: #fff; }
  .userinfo { width: 160px; min-width: 160px; padding: 10px 8px; border-right: 1px solid #ddd; background: rgba(0,0,0,.025); text-align: center; }
  .username { font-weight: bold; font-size: 0.875rem; color: #1f5a8f; display: block; margin-bottom: 4px; }
  .userrole, .post-count-sm { font-size: 0.75rem; color: #555; }
  .avatar-ph { width: 50px; height: 50px; background: #dde; border: 1px solid #bbb; border-radius: 2px; margin: 0 auto 6px; display: flex; align-items: center; justify-content: center; font-size: 1.25rem; }
  .postbody { flex: 1; min-width: 0; padding: 10px 12px; }
  .posthead { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 8px; border-bottom: 1px solid #eee; padding-bottom: 6px; font-size: 0.8125rem; color: #555; }
  .postcontent { font-size: 0.9375rem; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
  .archived-note { font-size: 0.75rem; color: #555; font-style: italic; margin-top: 6px; }

  form.stack { padding: 12px; }
  form.stack label, .authform label { display: block; font-size: 0.8125rem; font-weight: bold; color: #333; margin: 10px 0 3px; }
  form.stack label:first-child { margin-top: 0; }
  input[type=text], input[type=password], input[type=email], input[type=search], textarea {
    width: 100%; padding: 7px 8px; font-size: 0.9375rem; border: 1px solid #767676; font-family: Verdana, Arial, sans-serif; color: #222; background: #fff;
  }
  textarea { height: 160px; resize: vertical; }
  .btn { margin-top: 10px; padding: 8px 20px; background: #b32d00; color: #fff; border: none; font-size: 0.875rem; font-weight: bold; cursor: pointer; font-family: Verdana, sans-serif; }
  .btn:hover { background: #8a1c00; }
  .hint { font-size: 0.75rem; color: #555; margin-top: 2px; }

  .authform { max-width: 440px; margin: 20px auto; padding: 20px; background: #fff; border: 1px solid #ccc; }
  .authform h1 { font-size: 1.125rem; margin-bottom: 10px; color: #222; }
  .authform p { font-size: 0.8125rem; color: #444; margin-top: 12px; }
  .authform h2 { font-size: 1rem; margin-top: 18px; color: #222; }
  .qr { margin: 10px 0; }
  .qr svg { display: block; width: 220px; height: 220px; max-width: 100%; }
  .secret code, .recovery-codes code { font-family: Consolas, "Courier New", monospace; font-size: 1rem; color: #222; letter-spacing: 0.05em; word-break: break-all; }
  .recovery-codes { columns: 2; margin: 12px 0 0 24px; font-size: 0.875rem; }
  .recovery-codes li { padding: 2px 0; }
  .error { color: #a32900; background: #fff0f0; border-left: 4px solid #a32900; padding: 6px 10px; font-size: 0.8125rem; margin: 6px 0; }

  .notice { padding: 8px 10px; font-size: 0.8125rem; color: #333; background: #fffbe6; border: 1px solid #e8d000; }
  .empty { padding: 12px; text-align: center; color: #555; }
  .search-bar { padding: 8px 10px; background: #f5f5f5; border-bottom: 1px solid #ddd; }
  .search-bar form { display: flex; gap: 6px; }
  .search-bar .btn { margin-top: 0; }
  .tabs ul { list-style: none; display: flex; gap: 4px; margin: 0 0 6px; padding: 0; }
  .tabs li > a, .tabs li > span { display: inline-block; padding: 6px 12px; font-size: 0.8125rem; font-weight: bold; border: 1px solid #ccc; border-bottom: none; background: #eee; color: #1f5a8f; }
  .tabs li > span[aria-current="page"] { background: #fff; color: #222; }
  .profile-hint { padding: 0 12px 8px; margin: 0; }
  .claimed { font-size: 0.75rem; color: #555; }
  .inline-list { list-style: none; display: flex; flex-wrap: wrap; gap: 4px 12px; padding: 0; margin: 0; }
  .link-list { list-style: none; padding: 6px 10px; margin: 0; }
  .link-list li { padding: 4px 0; border-bottom: 1px solid #eee; }
  .claim { padding: 8px 10px; }
  .claim summary { cursor: pointer; font-weight: bold; color: #1f5a8f; }
  .claim p { font-size: 0.8125rem; color: #444; margin: 8px 0; }
  .claims { list-style: none; padding: 0; margin: 0; }
  .claims blockquote { margin: 6px 0; padding: 6px 10px; border-left: 3px solid #ccc; white-space: pre-wrap; font-size: 0.8125rem; }
  .summary { font-size: 0.8125rem; color: #444; padding: 4px 0; }

  #footer { background: #2a2a2a; border-top: 3px solid #cc3300; padding: 12px 0; margin-top: 16px; }
  #footer-inner { max-width: 1024px; margin: 0 auto; padding: 0 12px; color: #ccc; font-size: 0.75rem; text-align: center; }
  #footer-inner a { color: #fff; }

  @media (max-width: 640px) {
    .postbit { flex-direction: column; }
    .userinfo { width: auto; min-width: 0; border-right: none; border-bottom: 1px solid #ddd; display: flex; gap: 10px; align-items: center; text-align: left; }
    .avatar-ph { margin: 0; width: 36px; height: 36px; }
    .nav-search { margin-left: 0; width: 100%; }
    .nav-search input { flex: 1; width: auto; }
    .hide-narrow { display: none; }
  }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }

  #main:focus { outline: none; }
  h1.blockhead, h2.blockhead { margin: 0; }
  .blockhead-title { font-size: inherit; margin: 0; }
  .results { list-style: none; }
  .category { margin: 14px 0 6px; font-size: 1rem; color: #222; }
  .pagination { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; padding: 8px 0; font-size: 0.8125rem; }
  .pagination ul { list-style: none; display: flex; flex-wrap: wrap; gap: 4px; }
  .pagination a, .pagination span[aria-current] { display: inline-block; min-width: 32px; padding: 5px 9px; border: 1px solid #bbb; background: #fff; text-align: center; text-decoration: none; }
  .pagination span[aria-current] { background: #b32d00; color: #fff; border-color: #b32d00; font-weight: bold; }
  .post-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; padding-top: 6px; border-top: 1px solid #eee; }
  .inline-form { display: inline; }
  .btn-small { margin: 0; padding: 4px 10px; font-size: 0.75rem; background: #eee; color: #222; border: 1px solid #999; font-weight: normal; cursor: pointer; font-family: Verdana, sans-serif; text-decoration: none; display: inline-block; }
  .btn-small:hover { background: #ddd; color: #000; }
  .btn-danger { background: #a32900; color: #fff; border-color: #a32900; }
  .btn-danger:hover { background: #7a1f00; color: #fff; }
  .role { display: inline-block; font-size: 0.6875rem; font-weight: bold; padding: 1px 5px; border-radius: 2px; color: #fff; }
  .role-admin { background: #8a1c00; }
  .role-moderator { background: #1f5a8f; }
  .role-legacy { background: #555; }
  .mod-tools { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 8px 10px; background: #f3f3f3; border-top: 1px solid #ddd; }
  .mod-tools select { padding: 4px; font-size: 0.75rem; }
  details.report summary { cursor: pointer; font-size: 0.75rem; color: #1f5a8f; text-decoration: underline; }
  details.report form { margin-top: 6px; }
  .postcontent blockquote { margin: 6px 0 6px 4px; padding: 6px 10px; border-left: 4px solid #999; background: #f0f0f0; color: #222; white-space: pre-wrap; }
  mark { background: #ffe08a; color: #000; }
  .flash { padding: 8px 12px; margin-bottom: 10px; border-left: 4px solid #1f7a1f; background: #eef8ee; color: #143d14; font-size: 0.875rem; }
  .flash-error { border-left-color: #a32900; background: #fff0f0; color: #6b1b00; }
  .edited { font-size: 0.75rem; color: #555; font-style: italic; margin-top: 6px; }
  .honeypot { position: absolute; left: -10000px; width: 1px; height: 1px; overflow: hidden; }
  dl.profile { display: grid; grid-template-columns: max-content 1fr; gap: 6px 14px; padding: 12px; font-size: 0.875rem; }
  dl.profile dt { font-weight: bold; }
  .admin-row form { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .admin-row select, .admin-row input[type=text] { width: auto; padding: 4px; font-size: 0.8125rem; }
`;
