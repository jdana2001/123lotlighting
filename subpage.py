"""The /subcontractors/ page: who we are for subs, plus the application form.

The same file is used on every 123 site; each site's build.py passes in its own
SUB settings (brand, services, methods, copy). The form is handled by
src/subapply.js, which posts to this site's sub-apply function, or to the
123pothole.com backend for sites that don't have one (set "api").
"""
import html

AREAS = ["DuPage", "Will", "Cook", "Kane", "Kendall", "Lake", "McHenry"]


def _checks(name, opts):
    return '<div class="checks">' + "".join(
        f'<label><input type="checkbox" name="{name}" value="{html.escape(v)}"> {html.escape(t)}</label>' for v, t in opts) + "</div>"


def _radio(name, opts):
    return '<div class="checks">' + "".join(
        f'<label><input type="radio" name="{name}" value="{v}"> {t}</label>' for v, t in opts) + "</div>"


YN = [("yes", "Yes"), ("no", "No")]


def sub_page(sub, sub_hero, phone_link):
    """sub: dict with brand, name, legal, work, customers, services [(value, label)],
    methods [labels], equipment_hint, other_hint, winter_label, api (optional)."""
    name = html.escape(sub["name"])
    methods = (f'''  <fieldset class="full"><legend>Methods</legend>
    {_checks("methods", [(m, m) for m in sub["methods"]])}</fieldset>
''' if sub.get("methods") else "")
    api = f' data-api="{html.escape(sub["api"])}"' if sub.get("api") else ""
    return (sub_hero(f"Subcontract with {name}",
                     f"We sell {sub['work']} to {sub['customers']} across DuPage and Will County. "
                     "You do the work. No sales time, no chasing customers.",
                     kicker="For contractors", buttons=False)
            + f'''<section class="section"><div class="wrap">
<div style="max-width:760px">
<h2>How it works</h2>
<ul>
  <li><strong>We bring the work.</strong> We find the customers, sell the job and handle the property manager.</li>
  <li><strong>Clear scope.</strong> Every job comes with photos, the address and a written work order.</li>
  <li><strong>Fixed rates.</strong> You price our standard job menu once. No bidding every job, no haggling.</li>
  <li><strong>Batched where we can.</strong> We group nearby jobs so small ones are worth the trip.</li>
  <li><strong>Paid on completion.</strong> Send before-and-after photos and your invoice; we pay on the terms in our sub agreement.</li>
</ul>
<h2 style="margin-top:28px">What we need from you</h2>
<ul>
  <li>An established business with your own equipment and other customers</li>
  <li>General liability and auto insurance, naming {html.escape(sub["legal"])} as additional insured</li>
  <li>Any licenses your trade requires</li>
  <li>A signed W-9 and our subcontractor agreement</li>
</ul>
</div>

<h2 style="margin-top:36px">Apply</h2>
<p class="hint">Takes about 5 minutes. You can attach your insurance certificate and W-9 now or send them later.</p>
<form class="form" id="sub-form" data-brand="{html.escape(sub["brand"])}"{api} novalidate>
  <p class="hidden"><label>Leave this empty <input name="company_url" tabindex="-1" autocomplete="off"></label></p>
  <p class="full req-note"><span class="req" aria-hidden="true">*</span> Required</p>

  <h3 class="full">Your business</h3>
  <div class="full"><label for="a-company">Company name <span class="req" aria-hidden="true">*</span></label><input id="a-company" name="company" autocomplete="organization" required></div>
  <div><label for="a-first">First name <span class="req" aria-hidden="true">*</span></label><input id="a-first" name="first_name" autocomplete="given-name" required></div>
  <div><label for="a-last">Last name</label><input id="a-last" name="last_name" autocomplete="family-name"></div>
  <div><label for="a-email">Email <span class="req" aria-hidden="true">*</span></label><input id="a-email" type="email" name="email" autocomplete="email" required></div>
  <div><label for="a-phone">Phone <span class="req" aria-hidden="true">*</span></label><input id="a-phone" type="tel" name="phone" autocomplete="tel" required></div>
  <div><label for="a-web">Website</label><input id="a-web" name="website" autocomplete="url"></div>
  <div><label for="a-city">City you're based in</label><input id="a-city" name="city"></div>
  <div><label for="a-years">Years in business</label><input id="a-years" name="years" inputmode="numeric"></div>
  <div><label for="a-crew">Crew size</label><input id="a-crew" name="crew" inputmode="numeric"></div>

  <fieldset class="full"><legend>Services you do <span class="req" aria-hidden="true">*</span></legend>
    {_checks("services", sub["services"])}
    <input name="other_services" placeholder="Anything else? {html.escape(sub["other_hint"])}" style="margin-top:10px">
  </fieldset>
{methods}  <div class="full"><label for="a-equip">Main equipment</label><input id="a-equip" name="equipment" placeholder="{html.escape(sub["equipment_hint"])}"></div>
  <div class="full"><label for="a-lic">Licenses</label><input id="a-lic" name="licenses" placeholder="State or municipal licenses, if your trade needs them"></div>
  <fieldset class="full"><legend>Counties you cover</legend>
    {_checks("areas", [(a, a) for a in AREAS])}</fieldset>
  <div class="full"><label for="a-cust">A few commercial customers you work for now</label><input id="a-cust" name="customers" placeholder="Property managers, GCs, businesses"></div>

  <h3 class="full">Insurance and availability</h3>
  <fieldset><legend>General liability insurance?</legend>{_radio("gl", YN)}</fieldset>
  <fieldset><legend>Workers' comp?</legend>{_radio("wc", YN + [("sole", "Sole owner, no employees")])}</fieldset>
  <fieldset><legend>Can you name us as additional insured?</legend>{_radio("ai", YN)}</fieldset>
  <fieldset><legend>{html.escape(sub["winter_label"])}</legend>{_radio("winter", YN)}</fieldset>
  <fieldset><legend>Nights or weekends?</legend>{_radio("nights", YN)}</fieldset>
  <div><label for="a-min">Your minimum job</label><input id="a-min" name="minimum" placeholder="e.g. $500"></div>

  <h3 class="full">Documents <span class="hint">(optional now)</span></h3>
  <div><label for="a-coi">Certificate of insurance</label><input id="a-coi" type="file" accept="application/pdf,image/*"><p class="hint">PDF or photo, under 2 MB.</p></div>
  <div><label for="a-w9">W-9</label><input id="a-w9" type="file" accept="application/pdf,image/*"><p class="hint">PDF or photo, under 2 MB.</p></div>
  <div class="full"><label for="a-notes">Anything else we should know?</label><textarea id="a-notes" name="notes" rows="3"></textarea></div>
  <div class="full"><button class="btn btn-primary" type="submit" id="a-submit">Send application</button>
    <p class="form-status" id="a-status" role="status" aria-live="polite"></p></div>
</form>
<div id="sub-done" class="hidden"><h2>Thanks, we got it</h2><p>Check your email for next steps. We'll call you within a few business days. Questions? Call {phone_link()}.</p></div>
</div></section>
<script src="/subapply.js" defer></script>''')
