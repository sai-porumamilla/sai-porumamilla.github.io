# Paper Grooves shell API (branch rehaul-phase-1)
Page front matter: `layout: default`, `title`, `css: <page>` loads /assets/css/<page>.css. Only edit your own page CSS; never style.css.
Colors: --ink #103a33, --mint #bdeddd, --mint-soft #dcf3e9, --paper #faf8ef, --card #fffefa, --vermilion #ff633c, --yellow #ffce67, --muted #405f55, --rule #c3d3c9 (on paper), --rule-mint #86bdaa (on mint), --award-bg #ffe2cd, --award-ink #b4321a.
Fonts: --serif (DM Serif Display), --sans (DM Sans), --mono (IBM Plex Mono). Sizes: --radius 10px, --gutter (20px phone → 96px), --content 1248px, --band-pad.
Layout: <section class="band mint|paper|ink"><div class="wrap">…</div></section>. .sheet = white card, rule border, 10px radius.
Type: h1 display (100px desktop, ~59px at 390); h2 44px serif section heading; h3 28px serif card heading; h4 20px bold sans. .eyebrow = uppercase mono label, keeps double spaces ("Studio  /  @sai_folds"). .lede 24px intro. .muted.
Buttons: .btn ink pill; .btn.ghost white pill w/ rule border (paper on mint; inverts on ink). .chip mint-soft label; .chip.award vermilion tint.
Shared: .prose, .glance, .back, .paper-frame (_includes/photo-frame.html), cv-* crease viewer (_includes/crease-viewer.html, needs `crease_viewer: true`).
Footer: _includes/contact.html renders on every page with id="contact" — don't add another contact block.
Build: /private/tmp/claude-501/-Users-saiporumamilla-Library-Mobile-Documents-com-apple-CloudDocs-UC-FALL-2026-UI-sai-porumamilla-github-io/04780d5d-06af-4b30-9baf-f956d5434d44/scratchpad/jbuild.sh <src> <out> [serve]  (PORT env for serve). Jekyll is preinstalled; install nothing.
Design reference: home-desktop.png in this folder (Figma "01 · Home / Desktop"). Figma fileKey ION68V7Gyb87fvnh7lcXPo, home desktop node 36:3, home mobile 36:4, design notes 36:6 (if you have Figma tools).
