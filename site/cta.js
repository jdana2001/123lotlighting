// Quote prompts: slide-in box after 20s or halfway down the page, once per
// visit; hidden for 7 days after someone closes it. The mobile bottom bar is
// plain HTML in the page template.
(function () {
  var path = location.pathname;
  if (/^\/(quote|thank-you|privacy)\//.test(path)) return;
  function get(store, k) { try { return window[store].getItem(k); } catch (e) { return null; } }
  function set(store, k, v) { try { window[store].setItem(k, v); } catch (e) {} }
  var snoozed = Number(get("localStorage", "qp_snooze") || 0);
  if (Date.now() < snoozed || get("sessionStorage", "qp_shown")) return;

  var box, shown = false;
  function show() {
    if (shown) return;
    shown = true;
    set("sessionStorage", "qp_shown", "1");
    box = document.createElement("aside");
    box.className = "qp";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Get a quote");
    box.innerHTML =
      '<button type="button" class="qp-x" aria-label="Close">&times;</button>' +
      '<p class="qp-k">Fixed-price quotes</p>' +
      '<p class="qp-h">Lights out in your lot?</p>' +
      '<p class="qp-t">Tell us which poles and fixtures need work and we\'ll email you a fixed-price quote.</p>' +
      '<a class="btn btn-primary qp-go" href="/quote/">Get my quote</a>';
    document.body.appendChild(box);
    requestAnimationFrame(function () { box.classList.add("in"); });
    box.querySelector(".qp-x").addEventListener("click", close);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
  }
  function close() {
    if (!box) return;
    set("localStorage", "qp_snooze", String(Date.now() + 7 * 864e5));
    box.classList.remove("in");
    setTimeout(function () { if (box && box.parentNode) box.parentNode.removeChild(box); }, 300);
  }
  var timer = setTimeout(show, 20000);
  function onScroll() {
    var h = document.documentElement;
    if ((h.scrollTop + h.clientHeight) / h.scrollHeight >= 0.5) {
      clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      show();
    }
  }
  window.addEventListener("scroll", onScroll, { passive: true });
})();
