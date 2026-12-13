// Timeline activity: ten events about a city, placed in order one card at a time.
// timelineActivity(container, city, onClose) draws the whole activity inside container.
// Used by the game (rest and wait screens) and by the standalone prototype page.

// Scoring per card. A card is worth TL_STEPS[n], where n is the number of wrong guesses
// made on that card before it was placed. The last value is the floor: 4 or more wrong
// guesses still score this much, so no card scores less than 1.
// Each card is worth at most TL_STEPS[0] (20), so a perfect round of 9 cards is 180 points.
// Points are paid out as pounds, one point per pound (see awardTimeline in town.js).
var TL_STEPS = [20, 10, 5, 2, 1];
var TL_POINTS = TL_STEPS[0];   // the most a card can be worth
var TL_POOLS = {};   // town id -> pool from data/quiz/<id>.json (null if there is no usable file)
var TL_PENDING = {};
// The town id for a city name, as the game knows it.
function tlTownId(city){
 var ids=Object.keys(N||{});
 for(var i=0;i<ids.length;i++)if(N[ids[i]].n===city)return ids[i];
 return null;
}
// Loads the quiz pool for a town once. Missing files and unusable pools are cached as null.
function tlLoadPool(id){
 if(!id)return Promise.resolve(null);
 if(TL_POOLS[id]!==undefined)return Promise.resolve(TL_POOLS[id]);
 if(TL_PENDING[id])return TL_PENDING[id];
 TL_PENDING[id]=fetch("data/quiz/"+id+".json",{cache:"no-store"}).then(function(r){
  if(r.status===404)return null;
  if(!r.ok)throw new Error("quiz "+r.status);
  return r.json();
 }).then(function(j){
  if(j===null)return null;
  var pool=(j&&j.pool||[]).filter(function(e){return Number.isInteger(e.year)&&typeof e.text==="string"&&e.text.trim()});
  return pool.length>=10?pool:null;
 }).then(function(pool){
  TL_POOLS[id]=pool;
  delete TL_PENDING[id];
  return pool;
 },function(err){
  delete TL_PENDING[id];
  throw err;
 });
 return TL_PENDING[id];
}
// Draws the ten cards for a visit from the pool. The same town on the same day gives the same ten.
// One card per theme first, then the rest, keeping at least five years between cards where the pool allows.
function tlDraw(pool,city){
 var seed=mkSeed(),day=mkDayNo(),chosen=[];
 var pick=function(list,k){return list[Math.min(list.length-1,Math.floor(mkRoll(0,list.length,seed,city,day,"tl",k)))]};
 var themes=[];pool.forEach(function(e){if(themes.indexOf(e.theme)<0)themes.push(e.theme)});
 themes.forEach(function(t,k){
  var cands=pool.filter(function(e){return e.theme===t&&chosen.indexOf(e)<0});
  if(cands.length&&chosen.length<10)chosen.push(pick(cands,k));
 });
 var k=100,guard=0;
 while(chosen.length<10&&guard++<200){
  var rest=pool.filter(function(e){return chosen.indexOf(e)<0});
  if(!rest.length)break;
  var spaced=rest.filter(function(e){return chosen.every(function(c){return Math.abs(c.year-e.year)>=5})});
  chosen.push(pick(spaced.length?spaced:rest,k++));
 }
 return chosen.slice(0,10).sort(function(a,b){return a.year-b.year}).map(function(e){return{year:e.year,text:e.text,url:e.url||""}});
}

function timelineActivity(container, city, onClose, onFinish) {
  var events = [], deck = [], placed = [], pos = 1, wrong = {}, tried = {}, finished = false;
  var $ = function (sel) { return container.querySelector(sel); };
  var el = function (tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

  container.replaceChildren();
  container.classList.add("tl-activity");
  var head = el("div", "tl-head");
  head.append(el("h2", "tl-title", "City Timeline"));
  if (onClose) { var x = el("button", "tl-close alt", "Close"); x.onclick = onClose; head.append(x); }
  container.append(head, el("p", "tl-sub", "Ten events about " + city + ". The first is given. Tap a gap to place each card where it belongs."));
  var status = el("div", "tl-status"); status.setAttribute("role", "status"); container.append(status);
  var board = el("div", "tl-board"); board.hidden = true;
  var bar = el("div", "tl-scorebar");
  var points = el("span", "tl-points"), progress = el("span", "tl-progress");
  bar.append(points, progress);
  var message = el("div", "tl-message"); message.setAttribute("aria-live", "polite");
  var track = el("div", "tl-track"); track.setAttribute("aria-label", "Timeline, earliest on the left");
  var hand = el("div", "tl-hand"); hand.setAttribute("aria-live", "polite");
  var hint = el("p", "tl-hint");
  var result = el("div", "tl-result"); result.hidden = true;
  var final = el("p", "tl-final"), finalNote = el("p", "tl-note"), breakdown = el("ol", "tl-breakdown");
  result.append(final, finalNote, breakdown);
  board.append(bar, message, track, hand, hint, result);
  container.append(board);

  function setStatus(msg, busy) {
    status.replaceChildren();
    if (busy) status.append(el("span", "tl-spin"));
    status.append(msg || "");
  }
  function say(text, kind) { message.className = "tl-message" + (kind ? " " + kind : ""); message.textContent = text; }

  var cardIdx = function () { return pos < deck.length ? deck[pos] : null; };
  var scoreOf = function (idx) { return TL_STEPS[Math.min(wrong[idx] || 0, TL_STEPS.length - 1)]; };
  var maxPoints = function () { return (events.length - 1) * TL_POINTS; };
  // The given first card is not scored. A wrong guess on the card in hand comes off straight away.
  var totalPoints = function () {
    var placedScore = placed.filter(function (i) { return i !== deck[0]; }).reduce(function (s, i) { return s + scoreOf(i); }, 0);
    var h = cardIdx();
    // The card in hand loses its points straight away, so the total reflects its wrong guesses.
    return placedScore - (h !== null && !finished ? TL_POINTS - scoreOf(h) : 0);
  };
  // Is the card in hand correct in gap g? Only its two neighbours matter.
  var fits = function (idx, g) {
    var y = events[idx].year;
    var left = g > 0 ? events[placed[g - 1]].year : -Infinity;
    var right = g < placed.length ? events[placed[g]].year : Infinity;
    return y >= left && y <= right;
  };

  function startRound() {
    deck = events.map(function (_, i) { return i; });
    for (var i = deck.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = deck[i]; deck[i] = deck[j]; deck[j] = t; }
    placed = [deck[0]]; pos = 1; wrong = {}; tried = {}; finished = false;
    result.hidden = true; board.hidden = false;
    say("", "");
    render(true);
  }

  function tryPlace(g) {
    if (finished || cardIdx() === null || tried[g]) return;
    var idx = cardIdx();
    if (fits(idx, g)) {
      placed.splice(g, 0, idx);
      pos++;
      tried = {};   // the next card has its own gaps to try
      say("Correct, " + events[idx].year + ". +" + scoreOf(idx) + " points.", "good");
      if (pos >= deck.length) finish();
      render(true, idx);
    } else {
      wrong[idx] = (wrong[idx] || 0) + 1;
      tried[g] = true;
      say("Not there. This card is now worth " + scoreOf(idx) + " points. The red × marks a gap that's already wrong.", "bad");
      render(false);
    }
  }

  function render(scroll, newIdx) {
    points.textContent = String(totalPoints()) + " / " + maxPoints() + " points";
    progress.textContent = "Card " + Math.min(pos + 1, events.length) + " of " + events.length;
    drawHand();
    track.replaceChildren();
    var anchorEl = null, newEl = null;
    for (var i = 0; i <= placed.length; i++) {
      var slot = el("div", "tl-slot");
      if (!finished && cardIdx() !== null) {
        if (tried[i]) {
          var bad = el("button", "tl-gap bad", "×");
          bad.disabled = true; bad.setAttribute("aria-label", "Already tried here, wrong");
          slot.append(bad);
        } else {
          var g = el("button", "tl-gap", "+");
          g.setAttribute("aria-label", "Place the card in hand here, position " + (i + 1));
          (function (gap) { g.onclick = function () { tryPlace(gap); }; })(i);
          slot.append(g);
        }
      }
      if (i < placed.length) {
        var c = card(placed[i]);
        if (placed[i] === deck[0]) anchorEl = c;
        if (placed[i] === newIdx) newEl = c;
        slot.append(c);
      }
      track.append(slot);
    }
    var target = newEl || anchorEl;
    if (scroll && target && target.scrollIntoView) target.scrollIntoView({ inline: "center", block: "nearest" });
  }

  function drawHand() {
    var h = cardIdx();
    hand.replaceChildren();
    if (h === null || finished) { hand.hidden = true; hint.textContent = ""; return; }
    hand.hidden = false;
    hand.append(el("p", "tl-label", "Card in hand"), el("p", "tl-text", events[h].text));
    var n = wrong[h] || 0;
    hint.textContent = n ? "Tried " + n + (n === 1 ? " gap" : " gaps") + " so far. Keep going." : "Tap the gap where it belongs.";
  }

  function card(idx) {
    var e = events[idx];
    var c = el("div", "tl-card");
    if (idx === deck[0]) c.classList.add("anchor");
    if (finished) c.classList.add(wrong[idx] ? "final-wrong" : "final-right");
    c.append(el("div", "tl-year", String(e.year)), el("div", "tl-text", e.text));
    if (finished && e.url) {
      var a = el("a", "tl-src", "Source"); a.href = e.url; a.target = "_blank"; a.rel = "noopener";
      c.append(a);
    }
    return c;
  }

  function finish() {
    finished = true;
    var total = totalPoints();
    final.textContent = "Round over: " + total + " of " + maxPoints() + " points.";
    var perfect = placed.filter(function (i) { return i !== deck[0] && !wrong[i]; }).length;
    var payout = onFinish ? onFinish(total, maxPoints()) : "";
  finalNote.textContent = perfect + " of " + (events.length - 1) + " cards placed correctly first time." + (payout ? " " + payout : "");
    breakdown.replaceChildren();
    placed.forEach(function (idx) {
      var li = el("li"), n = wrong[idx] || 0;
      li.textContent = events[idx].year + ": " + events[idx].text + (idx === deck[0] ? " (given)" : n ? " (" + n + " wrong " + (n === 1 ? "guess" : "guesses") + ")" : " (first time)");
      breakdown.append(li);
    });
    result.hidden = false;
    hand.hidden = true; hint.textContent = "";
    say("Round over.", "good");
  }

  function begin(list) {
    events = list;
    setStatus("");
    startRound();
  }

  var id=tlTownId(city);
  setStatus("Finding events for " + city + "…", true);
  tlLoadPool(id).then(function (pool) {
    if (pool) { begin(tlDraw(pool, city)); return; }
    setStatus("No City Timeline quiz is available for this town.");
  }).catch(function (err) {
    setStatus("Could not load events: " + err.message);
  });
}
