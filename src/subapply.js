// Subcontractor application form (/subcontractors/).
(function () {
  var form = document.getElementById("sub-form");
  if (!form) return;
  var btn = document.getElementById("a-submit");
  var status = document.getElementById("a-status");
  var MAX_PDF = 1.8 * 1024 * 1024;
  var API = form.getAttribute("data-api") || "";
  var BRAND = form.getAttribute("data-brand") || "";

  function setStatus(msg, err) { status.textContent = msg; status.className = "form-status" + (err ? " err" : ""); }
  function all(name) { return Array.prototype.map.call(form.querySelectorAll('input[name="' + name + '"]:checked'), function (i) { return i.value; }); }
  function one(name) { var i = form.querySelector('input[name="' + name + '"]:checked'); return i ? i.value : ""; }
  function val(name) { var i = form.elements[name]; return i ? i.value.trim() : ""; }

  // Photos are shrunk to a readable JPEG; PDFs are sent as-is (up to 2 MB).
  function readFile(input, label) {
    var f = input.files && input.files[0];
    if (!f) return Promise.resolve(null);
    if (f.type === "application/pdf") {
      if (f.size > MAX_PDF) return Promise.reject(new Error("The " + label + " PDF is 2 MB or more. Leave it off and email it to us instead."));
      return new Promise(function (res, rej) {
        var r = new FileReader();
        r.onload = function () { res({ type: "application/pdf", data: String(r.result).split(",")[1] }); };
        r.onerror = function () { rej(new Error("Couldn't read the " + label + " file.")); };
        r.readAsDataURL(f);
      });
    }
    if (!/^image\//.test(f.type)) return Promise.reject(new Error("The " + label + " must be a PDF or a photo."));
    return new Promise(function (res, rej) {
      var img = new Image(), url = URL.createObjectURL(f);
      img.onload = function () {
        var s = Math.min(1, 2000 / Math.max(img.width, img.height));
        var c = document.createElement("canvas");
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        res({ type: "image/jpeg", data: c.toDataURL("image/jpeg", 0.85).split(",")[1] });
      };
      img.onerror = function () { rej(new Error("Couldn't read the " + label + " photo. Try a PDF instead.")); };
      img.src = url;
    });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var body = {
      company_url: val("company_url"), brand: BRAND, licenses: val("licenses"),
      company: val("company"), first_name: val("first_name"), last_name: val("last_name"),
      email: val("email"), phone: val("phone"), website: val("website"), city: val("city"),
      years: val("years"), crew: val("crew"), services: all("services"), other_services: val("other_services"),
      methods: all("methods"), equipment: val("equipment"), areas: all("areas"), customers: val("customers"),
      gl: one("gl"), wc: one("wc"), ai: one("ai"), winter: one("winter"), nights: one("nights"),
      minimum: val("minimum"), notes: val("notes"), files: {}
    };
    if (!body.company || !body.first_name || !body.phone || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email)) {
      setStatus("Please fill in your company, first name, phone and a valid email.", true); return;
    }
    if (!body.services.length && !body.other_services) { setStatus("Please pick at least one service.", true); return; }
    btn.disabled = true;
    setStatus("Sending…");
    Promise.all([readFile(document.getElementById("a-coi"), "insurance"), readFile(document.getElementById("a-w9"), "W-9")])
      .then(function (r) {
        if (r[0]) body.files.coi = r[0];
        if (r[1]) body.files.w9 = r[1];
        return fetch(API + "/.netlify/functions/sub-apply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        if (!x.ok) throw new Error(x.j.error || "Something went wrong. Please try again, or call us.");
        if (x.j.id) {
          try {
            fetch(API + "/.netlify/functions/sub-apply-process", {
              method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ id: x.j.id, k: x.j.k })
            }).catch(function () {});
          } catch (err) {}
        }
        form.style.display = "none";
        var done = document.getElementById("sub-done");
        done.classList.remove("hidden");
        done.scrollIntoView({ behavior: "smooth", block: "start" });
      })
      .catch(function (err) { btn.disabled = false; setStatus(err.message, true); });
  });
})();
