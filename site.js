/* Marble Hush website. Plain JavaScript, no outside files, no cookies, no storage. */
(function () {
  "use strict";
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- Menu ---------- */
  var menuButton = document.querySelector(".menu-button");
  var menu = $("menu");
  function setMenu(open) {
    menu.classList.toggle("open", open);
    menuButton.setAttribute("aria-expanded", String(open));
  }
  menuButton.addEventListener("click", function (e) { e.stopPropagation(); setMenu(!menu.classList.contains("open")); });
  menu.addEventListener("click", function (e) { if (e.target.closest("a")) setMenu(false); });
  document.addEventListener("click", function (e) { if (!e.target.closest("nav")) setMenu(false); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && menu.classList.contains("open")) { setMenu(false); menuButton.focus(); }
  });

  /* ---------- Store button (no store link until release day) ---------- */
  var when = $("faq-when");
  $("store-button").addEventListener("click", function (e) {
    e.preventDefault();
    when.open = true;
    when.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
    when.querySelector("summary").focus({ preventScroll: true });
  });

  /* ---------- The playable level ---------- */
  var COLORS = {
    g: { c: "#2fa84f", s: "leaf", name: "green leaf" },
    r: { c: "#e23b4a", s: "diamond", name: "red diamond" },
    b: { c: "#2f7de0", s: "drop", name: "blue drop" },
    y: { c: "#f5a623", s: "star", name: "yellow star" },
    p: { c: "#7b4fd6", s: "moon", name: "purple moon" }
  };
  // Tubes list marbles from the bottom up: the last one is the front marble.
  var LEVELS = [
    { jars: ["g", "r", "b", "y"], tubes: [["y", "g", "r"], ["g", "b", "y"], ["b", "r", "g"], ["r", "y", "b"]] },
    { jars: ["g", "r", "b", "y", "p"], tubes: [["p", "y", "g"], ["y", "p", "r"], ["g", "p", "y"], ["r", "b", "b"], ["b", "g", "r"]] }
  ];
  var TRAY = 5, JAR = 3;

  var el = {
    level: $("g-level"), jars: $("g-jars"), tray: $("g-tray"), tubes: $("g-tubes"), note: $("g-note"),
    undo: $("g-undo"), restart: $("g-restart"), over: $("g-over"), overTitle: $("g-over-title"),
    overText: $("g-over-text"), overButton: $("g-over-button"), overAlt: $("g-over-alt"), screen: document.querySelector(".screen")
  };
  var state, history, levelIndex = 0, nextId = 1, busy = false, pending = [], overAction = null, moves = 0;

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, reduced ? 0 : ms); }); }

  function newJar(col) { return col ? { col: col, ids: [], id: nextId++, closing: false, entering: true } : null; }

  function load(index) {
    levelIndex = index;
    var L = LEVELS[index];
    var queue = L.jars.slice();
    state = {
      tubes: L.tubes.map(function (t) { return t.map(function (c) { return { id: nextId++, col: c }; }); }),
      jars: [newJar(queue.shift()), newJar(queue.shift()), newJar(queue.shift())],
      queue: queue,
      tray: []
    };
    state.jars.forEach(function (j) { if (j) j.entering = false; });
    history = []; moves = 0; pending = [];
    el.level.textContent = "Level " + (index + 1);
    el.tubes.style.gridTemplateColumns = "repeat(" + state.tubes.length + ", minmax(0, 1fr))";
    hideOver();
    say(index === 0 ? "Tap a tube. Its top marble flies to its jar." : "Level 2 has five colours. Watch the tray!");
    render();
  }

  function marble(m) {
    var c = COLORS[m.col];
    return '<span class="m" data-id="' + m.id + '" style="--c:' + c.c + '"><svg aria-hidden="true"><use href="#s-' + c.s + '"/></svg></span>';
  }

  function render() {
    el.jars.innerHTML = state.jars.map(function (j, i) {
      if (!j) return '<div class="jar empty" aria-label="Empty place"></div>';
      var c = COLORS[j.col], slots = "";
      for (var k = 0; k < JAR; k++) {
        slots += k < j.ids.length
          ? '<span class="slot">' + marble({ id: j.ids[k], col: j.col }) + "</span>"
          : '<span class="slot hint" style="--c:' + c.c + '"><svg aria-hidden="true"><use href="#s-' + c.s + '"/></svg></span>';
      }
      return '<div class="jar' + (j.closing ? " closing" : "") + (j.entering ? " entering" : "") + '" data-jar="' + i +
        '" style="--c:' + c.c + '" role="img" aria-label="' + c.name + ' jar, ' + j.ids.length + ' of 3">' + slots + "</div>";
    }).join("");
    var cells = "";
    for (var t = 0; t < TRAY; t++) cells += '<span class="cell">' + (state.tray[t] ? marble(state.tray[t]) : "") + "</span>";
    el.tray.innerHTML = cells;
    el.tray.setAttribute("aria-label", "Tray, " + state.tray.length + " of " + TRAY + " slots used");
    el.tubes.innerHTML = state.tubes.map(function (tube, i) {
      var top = tube[tube.length - 1];
      var label = "Tube " + (i + 1) + (top ? ": front marble " + COLORS[top.col].name + ", " + tube.length + " left" : ": empty");
      return '<button class="tube' + (tube.length ? "" : " empty-tube") + '" type="button" data-tube="' + i + '" aria-label="' + label + '"' +
        (tube.length ? "" : " disabled") + ">" + tube.map(marble).join("") + "</button>";
    }).join("");
    el.undo.disabled = history.length === 0;
  }

  function rectOf(id) {
    var n = el.screen.querySelector('[data-id="' + id + '"]');
    return n ? n.getBoundingClientRect() : null;
  }

  function fly(id, from) {
    var target = el.screen.querySelector('[data-id="' + id + '"]');
    if (!target || !from || reduced || !target.animate) return Promise.resolve();
    var to = target.getBoundingClientRect();
    target.classList.add("hidden");
    var f = target.cloneNode(true);
    f.classList.remove("hidden");
    f.classList.add("fly");
    f.style.left = from.left + "px"; f.style.top = from.top + "px";
    f.style.width = from.width + "px"; f.style.height = from.height + "px";
    f.style.transformOrigin = "0 0";
    document.body.appendChild(f);
    var dx = to.left - from.left, dy = to.top - from.top, s = to.width / from.width;
    var anim = f.animate([
      { transform: "translate(0,0) scale(1)" },
      { transform: "translate(" + dx * 0.5 + "px," + (dy * 0.5 - 60) + "px) scale(" + ((1 + s) / 2) * 1.12 + ")", offset: 0.45 },
      { transform: "translate(" + dx + "px," + dy + "px) scale(" + s * 0.94 + ")", offset: 0.85 },
      { transform: "translate(" + dx + "px," + dy + "px) scale(" + s + ")" }
    ], { duration: 420, easing: "cubic-bezier(.45,0,.25,1)" });
    return new Promise(function (done) {
      var finish = function () { f.remove(); target.classList.remove("hidden"); done(); };
      anim.onfinish = finish; anim.oncancel = finish;
    });
  }

  function say(text) { el.note.textContent = text; }

  function tap(i) {
    if (el.over.hidden === false) return;
    if (busy) { if (pending.length < 6) pending.push(i); return; }
    busy = true;
    play(i).then(function () {
      busy = false;
      var next = pending.shift();
      if (next !== undefined) tap(next);
    });
  }

  function play(i) {
    var tube = state.tubes[i];
    if (!tube || !tube.length) return Promise.resolve();
    var m = tube[tube.length - 1];
    var jarIndex = -1;
    state.jars.forEach(function (j, k) { if (j && !j.closing && j.col === m.col && j.ids.length < JAR && jarIndex < 0) jarIndex = k; });
    if (jarIndex < 0 && state.tray.length >= TRAY) {
      pending = [];
      el.tray.classList.remove("full"); void el.tray.offsetWidth; el.tray.classList.add("full");
      showOver("lose");
      return Promise.resolve();
    }
    history.push(clone(state));
    moves++;
    var from = rectOf(m.id);
    tube.pop();
    if (jarIndex >= 0) {
      var jar = state.jars[jarIndex];
      jar.ids.push(m.id);
      render();
      if (moves === 1) say("Nice! Three marbles close a jar.");
      return fly(m.id, from).then(function () { return jar.ids.length === JAR ? closeJar(jarIndex) : null; }).then(checkEnd);
    }
    state.tray.push(m);
    render();
    say(state.tray.length >= TRAY - 1 ? "Careful, the tray is almost full!" : "No jar for that one yet, so it waits in the tray.");
    return fly(m.id, from).then(checkEnd);
  }

  function closeJar(k) {
    state.jars[k].closing = true;
    render();
    say("Jar closed! Here comes the next one.");
    return wait(480).then(function () {
      state.jars[k] = newJar(state.queue.shift());
      render();
      return wait(30);
    }).then(function () {
      var jar = state.jars[k];
      if (!jar) return null;
      jar.entering = false;
      var node = el.jars.querySelector('[data-jar="' + k + '"]');
      if (node) node.classList.remove("entering");
      return wait(260).then(function () { return pullFromTray(k); });
    });
  }

  function pullFromTray(k) {
    var jar = state.jars[k];
    var idx = -1;
    state.tray.forEach(function (m, n) { if (idx < 0 && m.col === jar.col) idx = n; });
    if (idx < 0) return Promise.resolve();
    var m = state.tray[idx];
    var from = rectOf(m.id);
    state.tray.splice(idx, 1);
    jar.ids.push(m.id);
    render();
    say("From the tray, straight into its jar.");
    return fly(m.id, from).then(function () {
      return jar.ids.length === JAR ? closeJar(k) : pullFromTray(k);
    });
  }

  function checkEnd() {
    var left = state.tray.length + state.tubes.reduce(function (a, t) { return a + t.length; }, 0);
    if (left === 0) { showOver(levelIndex === LEVELS.length - 1 ? "done" : "win"); }
  }

  function showOver(kind) {
    el.overAlt.hidden = true;
    if (kind === "win") {
      el.overTitle.textContent = "You did it!";
      el.overText.textContent = "Every jar is closed. Ready for a harder one?";
      el.overButton.textContent = "Next level";
      overAction = function () { load(levelIndex + 1); };
      confetti();
    } else if (kind === "done") {
      el.overTitle.textContent = "You've got it!";
      el.overText.textContent = "That's how Marble Hush works. The game has 120 levels, helpers and a map of 12 places.";
      el.overButton.textContent = "Play again";
      overAction = function () { load(0); };
      confetti();
    } else {
      el.overTitle.textContent = "The tray is full";
      el.overText.textContent = "That marble had nowhere to go. Take your last move back and try another tube.";
      el.overButton.textContent = "Undo";
      overAction = undo;
      el.overAlt.hidden = false;
    }
    el.over.hidden = false;
    say("");
    el.overButton.focus({ preventScroll: true });
  }

  function hideOver() {
    el.over.hidden = true;
    var c = el.screen.querySelector(".confetti");
    if (c) c.remove();
  }

  function undo() {
    if (!history.length || busy) return;
    state = history.pop();
    state.jars.forEach(function (j) { if (j) { j.entering = false; j.closing = false; } });
    hideOver();
    render();
    say("Move taken back.");
  }

  function confetti() {
    if (reduced) return;
    var box = document.createElement("div");
    box.className = "confetti";
    var cols = ["#ffc83a", "#e8559b", "#2fa84f", "#2f7de0", "#7b4fd6", "#e23b4a"];
    for (var n = 0; n < 40; n++) {
      var i = document.createElement("i");
      i.style.left = Math.random() * 100 + "%";
      i.style.background = cols[n % cols.length];
      i.style.setProperty("--dx", (Math.random() * 120 - 60) + "px");
      i.style.setProperty("--r", (Math.random() * 720 - 360) + "deg");
      i.style.animationDelay = Math.random() * 0.4 + "s";
      box.appendChild(i);
    }
    el.screen.appendChild(box);
    setTimeout(function () { box.remove(); }, 2200);
  }

  el.tubes.addEventListener("click", function (e) {
    var b = e.target.closest("[data-tube]");
    if (b) tap(Number(b.getAttribute("data-tube")));
  });
  el.undo.addEventListener("click", undo);
  el.restart.addEventListener("click", function () { if (!busy) load(levelIndex); });
  el.overButton.addEventListener("click", function () { if (overAction) overAction(); });
  el.overAlt.addEventListener("click", function () { load(levelIndex); });
  load(0);

  /* ---------- Places: switch the world ---------- */
  var PLACES = [
    ["Sunny Meadow", "#8fe3a0", "#2f9e5a"], ["Candy Coast", "#ffb3d4", "#e0407f"], ["Bubble Bay", "#8fe0f2", "#1d8fb8"],
    ["Starry Night", "#b9a6ff", "#5a44c9"], ["Berry Woods", "#d7a8f0", "#8a3fb8"], ["Honey Dunes", "#ffd98a", "#d08a00"],
    ["Coral Reef", "#ffb8a8", "#e0533f"], ["Snowy Peaks", "#dff2ff", "#4f8fd0"], ["Lantern Town", "#ffc8a0", "#e06a1f"],
    ["Jelly Jungle", "#b8f08f", "#4fa81f"], ["Cloud Castle", "#e8e0ff", "#7a6ae0"], ["Moon Garden", "#c8f0e0", "#2fa88f"]
  ];
  var places = $("places"), tabs = Array.prototype.slice.call(document.querySelectorAll("#place-tabs [role=tab]"));
  function showPlace(n, focus) {
    var p = PLACES[n], first = n * 10 + 1, last = first + 9;
    places.style.setProperty("--land", p[1]);
    places.style.setProperty("--edge", p[2]);
    tabs.forEach(function (t, k) {
      t.setAttribute("aria-selected", String(k === n));
      t.tabIndex = k === n ? 0 : -1;
    });
    if (focus) tabs[n].focus();
    $("place-name").textContent = p[0];
    $("place-title").textContent = p[0];
    $("place-levels").textContent = "Levels " + first + " to " + last;
    $("place-hard").textContent = "Level " + last + " is the hard level. Win it to open the mega chest" + (n < 11 ? " and clear the clouds over " + PLACES[n + 1][0] + "." : ".");
    var picture = $("place-img");
    picture.src = "place-" + (n < 9 ? "0" : "") + (n + 1) + "-360.webp";
    picture.alt = p[0] + " on the level map in the game";
    var row = "";
    for (var l = first; l <= last; l++) row += "<span" + (l === last ? ' class="hard"' : "") + ">" + l + "</span>";
    $("levels-row").innerHTML = row;
    var card = $("place-card"), name = $("place-name");
    [card, name].forEach(function (x) { x.classList.remove("swap"); void x.offsetWidth; x.classList.add("swap"); });
  }
  tabs.forEach(function (t, k) {
    t.tabIndex = k === 0 ? 0 : -1;
    t.addEventListener("click", function () { showPlace(k, false); });
    t.addEventListener("keydown", function (e) {
      var to = null;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") to = (k + 1) % tabs.length;
      if (e.key === "ArrowLeft" || e.key === "ArrowUp") to = (k - 1 + tabs.length) % tabs.length;
      if (e.key === "Home") to = 0;
      if (e.key === "End") to = tabs.length - 1;
      if (to !== null) { e.preventDefault(); showPlace(to, true); }
    });
  });
  showPlace(0, false);

  /* ---------- Screens rail and big view ---------- */
  var rail = $("rail");
  function step() { var li = rail.querySelector("li"); return li ? li.getBoundingClientRect().width + 22 : 270; }
  $("rail-prev").addEventListener("click", function () { rail.scrollBy({ left: -step(), behavior: reduced ? "auto" : "smooth" }); });
  $("rail-next").addEventListener("click", function () { rail.scrollBy({ left: step(), behavior: reduced ? "auto" : "smooth" }); });

  var shots = Array.prototype.slice.call(rail.querySelectorAll("button[data-full]"));
  var box = $("lightbox"), lbImg = $("lb-img"), lbCap = $("lb-cap"), current = 0, opener = null;
  function showShot(n) {
    current = (n + shots.length) % shots.length;
    var b = shots[current], img = b.querySelector("img");
    lbImg.src = b.getAttribute("data-full");
    lbImg.alt = img.alt;
    lbCap.textContent = b.querySelector("figcaption").textContent;
  }
  if (typeof box.showModal === "function") {
    shots.forEach(function (b, n) {
      b.addEventListener("click", function () { opener = b; showShot(n); box.showModal(); });
    });
    $("lb-prev").addEventListener("click", function () { showShot(current - 1); });
    $("lb-next").addEventListener("click", function () { showShot(current + 1); });
    $("lb-close").addEventListener("click", function () { box.close(); });
    box.addEventListener("click", function (e) { if (e.target === box) box.close(); });
    box.addEventListener("keydown", function (e) {
      if (e.key === "ArrowLeft") showShot(current - 1);
      if (e.key === "ArrowRight") showShot(current + 1);
    });
    box.addEventListener("close", function () { if (opener) opener.focus(); });
    var touchX = null;
    box.addEventListener("touchstart", function (e) { touchX = e.touches[0].clientX; }, { passive: true });
    box.addEventListener("touchend", function (e) {
      if (touchX === null) return;
      var dx = e.changedTouches[0].clientX - touchX;
      if (Math.abs(dx) > 40) showShot(current + (dx < 0 ? 1 : -1));
      touchX = null;
    });
  } else {
    shots.forEach(function (b) { b.addEventListener("click", function () { window.open(b.getAttribute("data-full"), "_blank", "noopener"); }); });
  }

  /* ---------- Trailer ---------- */
  var video = $("trailer-video"), playBig = $("play-big");
  playBig.hidden = false;
  playBig.addEventListener("click", function () {
    var p = video.play();
    if (p && p.catch) p.catch(function () {});
    video.focus();
  });
  video.addEventListener("play", function () { playBig.hidden = true; });
  video.addEventListener("ended", function () { playBig.hidden = false; });
})();
