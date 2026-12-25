// Stand-ins for real sites, so the tests need no internet.
// The YouTube one copies the element names and the loading behaviour seen on
// the real site in December 2026.
export const youtube = (url) => {
  const watch = url.pathname === "/watch";
  const search = url.pathname === "/results";
  const guide = `<ytd-guide-renderer><div id="sections"><ytd-guide-section-renderer><div id="items">
    <ytd-guide-entry-renderer><a id="endpoint" title="Accueil" href="/">Accueil</a></ytd-guide-entry-renderer>
    <ytd-guide-entry-renderer id="g-shorts"><a id="endpoint" title="Shorts">Shorts</a></ytd-guide-entry-renderer>
    <ytd-guide-entry-renderer id="g-subs"><a id="endpoint" title="Abonnements" href="/feed/subscriptions">Abonnements</a></ytd-guide-entry-renderer>
    <ytd-guide-collapsible-section-entry-renderer id="g-more"><ytd-guide-entry-renderer><a title="Plus">Plus</a></ytd-guide-entry-renderer>
      <ytd-guide-entry-renderer><a href="/premium">Premium</a></ytd-guide-entry-renderer><ytd-guide-entry-renderer><a href="/gaming">Jeux</a></ytd-guide-entry-renderer></ytd-guide-collapsible-section-entry-renderer>
  </div></ytd-guide-section-renderer></div></ytd-guide-renderer>`;
  const main = watch ? `
    <ytd-watch-flexy><div id="columns"><div id="primary"><div id="movie_player">player<div class="ytp-ce-element">card</div><div class="ytp-autonav-toggle-button" aria-checked="true"></div></div>
    <ytd-watch-metadata><div id="owner"><div id="sponsor-button">Rejoindre</div><div id="subscribe-button">S'abonner</div></div>
      <ytd-menu-renderer><div id="top-level-buttons-computed"><yt-button-view-model id="b-share"><button aria-label="Partager">P</button></yt-button-view-model></div>
      <div id="flexible-item-buttons"><yt-button-view-model id="b-thanks"><button aria-label="Merci">M</button></yt-button-view-model><yt-button-view-model id="b-save"><button aria-label="Enregistrer">E</button></yt-button-view-model></div></ytd-menu-renderer></ytd-watch-metadata>
    <ytd-comments id="comments"><ytd-item-section-renderer><div id="contents"><ytd-comment-thread-renderer>first!</ytd-comment-thread-renderer></div></ytd-item-section-renderer></ytd-comments></div>
    <div id="secondary"><div id="chat-container"></div><div id="related"><ytd-item-section-renderer><div id="contents"><yt-lockup-view-model>other video</yt-lockup-view-model></div></ytd-item-section-renderer></div></div></div></ytd-watch-flexy>`
    : `${search ? "<ytd-search><ytd-section-list-renderer>" : '<ytd-browse page-subtype="home"><ytd-rich-grid-renderer>'}<div id="contents"></div>${search ? "</ytd-section-list-renderer></ytd-search>" : "</ytd-rich-grid-renderer></ytd-browse>"}`;
  return `<!DOCTYPE html><html lang="fr"><head><title>YouTube</title><style>
    body{margin:0;font:14px Arial} ytd-guide-renderer{float:left;width:180px;display:block} ytd-guide-entry-renderer,yt-lockup-view-model,ytd-comments,ytd-watch-flexy,ytd-rich-section-renderer,ytd-video-renderer,ytd-ad-slot-renderer,ytd-continuation-item-renderer{display:block}
    ytd-rich-grid-renderer #contents{display:flex;flex-wrap:wrap} ytd-rich-item-renderer{width:30%;height:150px;margin:4px;background:#dde;display:block} ytd-continuation-item-renderer{width:100%;height:60px;background:#fdd}
    ytd-video-renderer{height:120px;margin:4px;background:#dde} #columns{display:flex} #primary{flex:1} #secondary{width:300px;background:#eee} #movie_player{height:300px;background:#333;color:#fff}
    </style></head><body>${guide}<div id="page">${main}</div><script>
    window.resizes = 0; addEventListener("resize", () => resizes++);
    const list = document.querySelector("${search ? "ytd-search" : "ytd-browse"} #contents");
    let batch = 0;
    const el = (t, h) => { const e = document.createElement(t); e.innerHTML = h || ""; return e; };
    const load = () => {
      batch++;
      list.querySelector("ytd-continuation-item-renderer")?.remove();
      ${search ? `const s = el("ytd-item-section-renderer"); s.append(...Array.from({length:20}, (_, i) => el("ytd-video-renderer", '<a href="/watch?v=s' + batch + '-' + i + '">Result ' + batch + "-" + i + "</a>")));
        if (batch === 1) s.append(el("grid-shelf-view-model", '<a href="/shorts/abc">short</a>'), el("ytd-ad-slot-renderer", "ad")); list.append(s);`
      : `for (let i = 0; i < 24; i++) list.append(el("ytd-rich-item-renderer", '<a href="/watch?v=h' + batch + "-" + i + '">Video ' + batch + "-" + i + "</a>"));
        if (batch === 1) { list.children[3].innerHTML = "<ytd-ad-slot-renderer>ad</ytd-ad-slot-renderer>"; list.children[4].innerHTML = '<a href="/watch?v=x&list=RDx">mix</a>'; const s = el("ytd-rich-section-renderer", '<ytd-rich-shelf-renderer is-shorts=""><a href="/shorts/xyz" id="a-short">S</a></ytd-rich-shelf-renderer>'); s.id = "shorts-shelf"; list.append(s); const g = el("ytd-rich-section-renderer", '<a href="/playables">Jeux</a>'); g.id = "games-shelf"; list.append(g); }`}
      if (batch < 4) { const c = el("ytd-continuation-item-renderer", "loading"); list.append(c); new IntersectionObserver((e, o) => { if (e.some((x) => x.isIntersecting)) { o.disconnect(); setTimeout(load, 150); } }).observe(c); }
    };
    if (list) load();
    const menu = document.querySelector("ytd-menu-renderer");
    if (menu) menu.data = { topLevelButtons: [{ buttonViewModel: { iconName: "SHARE", accessibilityText: "Partager" } }], flexibleItems: [{ menuFlexibleItemRenderer: { topLevelButton: { buttonViewModel: { iconName: "MONEY_HEART", accessibilityText: "Merci" } } } }, { menuFlexibleItemRenderer: { topLevelButton: { buttonViewModel: { iconName: "PLAYLIST_ADD", accessibilityText: "Enregistrer" } } } }] };
    document.querySelector(".ytp-autonav-toggle-button")?.addEventListener("click", (e) => e.target.setAttribute("aria-checked", e.target.getAttribute("aria-checked") !== "true"));
    </script></body></html>`;
};

export const news = `<!DOCTYPE html><html><head><title>News</title><meta http-equiv="Content-Security-Policy" content="style-src 'nonce-abc'"><style nonce="abc">
  body{margin:0;font:16px Georgia} header{height:60px;background:#eee;padding:16px} .wrap{display:flex;gap:24px;padding:24px;max-width:1000px;margin:auto} main{flex:1} aside{width:260px}
  .css-1x9k2z{background:#fff4d6;padding:16px;margin-bottom:16px} .card{border:1px solid #ccc;padding:16px;margin-bottom:12px} .promo{background:#e6f3ff}</style></head><body>
  <header><h1>The Daily Example</h1></header><div class="wrap"><main>
  ${[1, 2, 3].map((n) => `<article class="card story"><h2>Story ${n}</h2><p>Some text about story ${n}.</p></article><div class="card promo css-9zk31a"><h3>Subscribe now</h3><p>Offer ${n}</p></div>`).join("")}
  </main><aside><div class="css-1x9k2z"><h3>Most read</h3><ul><li>One</li><li>Two</li></ul></div><div class="css-1x9k2z"><h3>Newsletter</h3><p>Join us</p></div></aside></div></body></html>`;
