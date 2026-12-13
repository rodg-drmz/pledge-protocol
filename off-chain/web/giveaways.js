export const giveawayTemplate = {
  id: "template-giveaway",
  template: true,
  terms: {
    kind: "giveaway",
    title: "Community Giveaway",
    place: "San Diego",
    category: "Networking",
    currency: "Demo tUSDM",
    boxA: "Mudwater Bored Ape Yacht Club",
    boxB: "Pudgy Penguins",
    capA: 1300,
    capB: 1300,
  },
};
export const isGiveaway = (p) => p?.terms?.kind === "giveaway";
const amount = (micro) => (micro / 1e6).toLocaleString(undefined, { maximumFractionDigits: 6 });
const names = (t) => [t.boxA, t.boxB];
const phaseNames = {
  open: "Funding open",
  purchase: "Awaiting purchase receipt",
  review: "Receipt ready for review",
  returnable: "Ready to refund",
  cancelled: "Cancelled and refunded",
  returned: "Funds returned",
  paid: "Buyer reimbursed",
  unavailable: "Checking the contract",
};
const input = (label, name, type, attributes) =>
  "<label>" + label + '<input required name="' + name + '" type="' + type + '" ' + attributes + "></label>";
const dateValue = (time) => {
  const d = new Date(time);
  return new Date(time - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const submit = (label) => '<button type="submit" class="primary">' + label + "</button>";

export function giveawayCard(p, { esc, icon, coverPhoto, saved }) {
  const t = p.terms,
    id = p.id ?? p.hash;
  return (
    '<article><div class="cover">' +
    coverPhoto(t.category) +
    '<span class="badge">' +
    (p.template ? "Template" : "Preprod giveaway") +
    '</span><button class="save" data-save="' +
    id +
    '" aria-label="Save ' +
    esc(t.title) +
    '" aria-pressed="' +
    saved.has(id) +
    '">' +
    icon("bookmark") +
    '</button></div><div class="info"><div class="row"><h3><button data-open="' +
    id +
    '">' +
    esc(t.title) +
    "</button></h3></div><p>" +
    icon("pin") +
    esc(t.place) +
    "</p><p>Which box would you fund?</p><p>" +
    names(t).map(esc).join(" or ") +
    '</p><div class="view-sessions"><button class="invite-action" data-open="' +
    id +
    '">' +
    (p.template ? "Host a giveaway" : phaseNames[p.phase]) +
    " " +
    icon("arrow") +
    "</button></div></div></article>"
  );
}
export function giveawayCreateForm(wallet, esc) {
  const t = giveawayTemplate.terms,
    now = Date.now();
  const text = (label, name, value) =>
    input(label, name, "text", 'maxlength="64" value="' + esc(value) + '"');
  const box = (letter, name) =>
    input(
      "Box " + letter,
      "box" + letter,
      "text",
      'list="box-options" maxlength="64" value="' + esc(name) + '"',
    ) +
    input(
      "Purchase limit · Demo tUSDM",
      "cap" + letter,
      "number",
      'min="1" max="10000" step=".01" value="1300"',
    );
  return (
    '<form data-box="boxCreate" class="giveaway-form"><p>Pool support for one card box to give away at your local event.</p>' +
    text("Giveaway name", "title", "DRMZ Community Giveaway") +
    text("Event location", "place", "San Diego") +
    '<div class="box-pair"><div>' +
    box("A", t.boxA) +
    "</div><div>" +
    box("B", t.boxB) +
    '</div></div><datalist id="box-options"><option>Mudwater Bored Ape Yacht Club</option><option>Pudgy Penguins</option><option>VeeFriends</option></datalist>' +
    "<p>Each funding goal includes Pledge’s 1% fee. If both boxes qualify, the one with more dedicated support wins. Box A wins an exact tie.</p>" +
    input(
      "Buyer’s Preprod wallet",
      "buyer",
      "text",
      'placeholder="addr_test1…" autocomplete="off" value="' + esc(wallet?.bech32 ?? "") + '"',
    ) +
    input(
      "Independent receipt reviewer’s wallet",
      "reviewer",
      "text",
      'placeholder="addr_test1…" autocomplete="off"',
    ) +
    '<div class="box-pair">' +
    input(
      "Funding closes · local time",
      "closes",
      "datetime-local",
      'value="' + dateValue(now + 86400000) + '"',
    ) +
    input(
      "Reimburse by · local time",
      "confirmBy",
      "datetime-local",
      'value="' + dateValue(now + 172800000) + '"',
    ) +
    "</div>" +
    "<p>Choose different wallets for the buyer and reviewer. For this Preprod rehearsal, use a sample receipt. Reimbursement is in demo tokens. Publishing locks a refundable 4 tADA reserve.</p>" +
    submit("Review giveaway") +
    "</form>"
  );
}

export function giveawayDetails(p, wallet, { esc, stamp, inviteControls }) {
  const t = p.terms;
  if (p.template)
    return (
      "<p>Which box would you fund for your next community giveaway? Back " +
      esc(t.boxA) +
      ", " +
      esc(t.boxB) +
      ', or either box with one pledge.</p><p>Set a spending limit for each box and choose who will buy it and who will check the receipt. If funding falls short, everyone can recover their pledge.</p><button class="primary" data-use="' +
      p.id +
      '">Create this giveaway</button>'
    );
  const options = names(t),
    who = wallet?.bech32,
    key = wallet?.addr?.slice(2, 58);
  const form = (action, body) => '<form class="giveaway-form" data-box="' + action + '">' + body + "</form>";
  const file =
    input("Redacted purchase receipt", "receipt", "file", "") +
    "<small>Only its fingerprint goes on chain. The file stays on this device.</small>";
  const refunds = form("boxReturn", submit("Review full refund"));
  const connected = !!wallet;
  let control = "";
  if (!connected && ["open", "purchase", "review", "returnable"].includes(p.phase))
    control = '<button class="primary" data-action="wallet">Connect wallet</button>';
  else if (p.phase === "open" && p.entries.length < 32)
    control = form(
      "boxJoin",
      '<label>Which box would you fund?<select name="choice"><option value="2">Either box</option>' +
        options.map((n, i) => '<option value="' + i + '">' + esc(n) + " only</option>").join("") +
        "</select></label>" +
        input("Your pledge · Demo tUSDM", "support", "number", 'min="1" max="10000" step=".01" value="10"') +
        "<small>Your wallet also locks 2 refundable tADA.</small>" +
        submit("Review and Pledge"),
    );
  else if (p.phase === "purchase" && key === p.buyerKey)
    control = form(
      "boxClaim",
      input(
        "Actual purchase price · Demo tUSDM",
        "support",
        "number",
        'min="1" max="' + [t.capA, t.capB][p.winner] + '" step=".01"',
      ) +
        file +
        submit("Review reimbursement request"),
    );
  else if (p.phase === "review" && key === p.reviewerKey)
    control = form(
      "boxPay",
      "<p>Check the item and price on the receipt the buyer shared with you.</p>" +
        file +
        submit("Review buyer reimbursement"),
    );
  else if (p.phase === "returnable") control = refunds;
  const breakdown = options
    .map(
      (n, i) =>
        "<div><strong>" +
        esc(n) +
        "</strong><span>" +
        amount(p.totals[i]) +
        " dedicated · " +
        amount(p.targets[i]) +
        " goal</span></div>",
    )
    .join("");
  const cancel =
    key === p.hostKey && p.stateRef
      ? form("boxCancel", '<button class="quiet">Review cancellation and refunds</button>')
      : "";
  return (
    '<section class="plan giveaway-detail" data-parent="' +
    p.hash +
    '" data-head="' +
    esc([p.stateRef, p.phase, who].join("|")) +
    '"><p class="location">' +
    esc(t.place) +
    " · Demo tUSDM</p><h3>" +
    phaseNames[p.phase] +
    '</h3><div class="box-totals">' +
    breakdown +
    "<div><strong>Either box</strong><span>" +
    amount(p.totals[2]) +
    " flexible · spent once</span></div></div>" +
    (p.winner >= 0 && !["open", "cancelled"].includes(p.phase)
      ? "<p>Selected box · <b>" + esc(options[p.winner]) + "</b></p>"
      : "") +
    (p.price
      ? "<p>" +
        (p.phase === "paid" ? "Buyer received" : "Receipt amount") +
        " · <b>" +
        amount(p.price) +
        " Demo tUSDM</b>.</p>"
      : "") +
    control +
    (p.phase === "open" && p.entries.length === 32
      ? "<p>All 32 commitments are in. Funding closes " + esc(stamp(t.closes)) + ".</p>"
      : "") +
    '<button class="quiet refresh-availability" type="button" data-action="refresh">Refresh availability</button>' +
    "<details><summary>Funding and refund rules</summary><p>Funding closes " +
    esc(stamp(t.closes)) +
    ". Reimbursement closes " +
    esc(stamp(t.confirmBy)) +
    ". Both times are local to you.</p><p>Dedicated pledges for the selected box fund it first, then either-box pledges, oldest first within each group. If both qualify, more dedicated support wins. " +
    esc(t.boxA) +
    " wins an exact tie.</p><p>The reviewer checks the buyer’s receipt. Pledge takes 1% of the amount spent. Excess support, losing-box pledges and refundable tADA return at settlement. Anyone can submit refunds after a missed deadline. Funding the box gives no advantage in the giveaway.</p><p>Buyer <code>" +
    esc(t.buyer) +
    "</code></p><p>Reviewer <code>" +
    esc(t.reviewer) +
    "</code></p></details>" +
    cancel +
    inviteControls(p) +
    "</section>"
  );
}

export async function giveawayRequest(form) {
  const fields = Object.fromEntries(new FormData(form)),
    action = form.dataset.box,
    parent = form.closest(".plan")?.dataset.parent;
  if (action === "boxCreate")
    return {
      action,
      boxTerms: {
        ...fields,
        kind: "giveaway",
        currency: "Demo tUSDM",
        category: "Networking",
        buyer: fields.buyer.trim(),
        reviewer: fields.reviewer.trim(),
        capA: Number(fields.capA),
        capB: Number(fields.capB),
        closes: Date.parse(fields.closes),
        confirmBy: Date.parse(fields.confirmBy),
      },
    };
  const req = { action, parent };
  if ("choice" in fields) req.choice = Number(fields.choice);
  if ("support" in fields) req.support = Number(fields.support);
  if (fields.receipt) {
    if (!fields.receipt.size || fields.receipt.size > 15 * 1024 * 1024)
      throw Error("Choose a receipt file up to 15 MB.");
    const hash = await crypto.subtle.digest("SHA-256", await fields.receipt.arrayBuffer());
    req.receiptHash = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return req;
}
