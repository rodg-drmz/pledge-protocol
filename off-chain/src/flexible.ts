import {
  collateral,
  deserializeAddress,
  deserializeDatum,
  getUtxoMinLovelace,
  guard,
  mConStr,
  mConStr0,
  mConStr1,
  mConStr2,
  mint,
  output,
  referenceInput,
  resolveScriptHash,
  spend,
  stringToHex,
  TxBuilder,
  validity,
  type BuiltTx,
  type NetworkInput,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import {
  addressData,
  addressFromData,
  ContributionFundingError,
  markerScript,
  UserError,
  type Node,
  type MeetupEvent,
} from "./meetup.js";
import { type GiftCardProvider, LANGUAGE_VERSION } from "./contract.js";
import { ProtocolSettings, type SettingsDeployment } from "./settings.js";
import { createPlan } from "./plans.js";
import { openings, matchSessions, type Session } from "./match.js";
import { isStableCurrency, meetupCurrency, returnAda, tokenUnits, formatToken } from "./meetup-currency.js";

type Terms = Parameters<typeof createPlan>[1];
export const flexActions = [
  "flexCreate",
  "flexJoin",
  "flexSponsor",
  "flexSettle",
  "flexClose",
  "flexRefund",
] as const;
export type FlexAction = (typeof flexActions)[number];
export const isFlexAction = (s: string): s is FlexAction => flexActions.some((a) => a === s);
type Ref = UTxO["input"];
type Support = { address: string; amount: number };
export type FlexRecord = MeetupEvent & {
  terms?: Terms;
  choices?: Session[];
  slot?: Session;
  quantity?: number;
  together?: boolean;
  support?: number;
  reviewHead?: string;
  consumed?: string[];
  created: number;
};
type Launch = FlexRecord & { terms: Terms; seed: Ref; unit: string };
type Request = {
  action: FlexAction;
  terms: Terms;
  quantity?: number;
  choices: Session[];
  together?: boolean;
  slot: Session;
  support?: number;
  targets?: string[];
  target: string;
};
const slots: Session[] = ["early", "late"];
const badge = stringToHex("Flexible"),
  reserve = 3_000_000n;
const key = (a: string) => deserializeAddress(a).pubKeyHash;
const id = (r: Ref) => r.txHash + "#" + r.outputIndex;
const refData = (r: Ref) => mConStr0([r.txHash, BigInt(r.outputIndex)]);
const bit = (slot: Session) => (slot === "early" ? 1 : 2);
const value = (token: string | undefined, ada: bigint, units: bigint): Record<string, bigint> =>
  token ? { lovelace: ada, ...(units ? { [token]: units } : {}) } : { lovelace: ada + units };
function must(value: unknown, msg: string): asserts value {
  if (!value) throw new UserError(msg);
}
const unitOf = (t: Terms) => (isStableCurrency(t.currency) ? tokenUnits[t.currency] : undefined);
const amountOf = (u: UTxO, unit: string) =>
  BigInt(u.output.amount.find((a) => a.unit === unit)?.quantity ?? 0);
const micro = (n: number) => BigInt(n) * 1000000n;
const rulesData = (p: Launch) => {
  const t = p.terms,
    unit = unitOf(t) ?? "";
  return mConStr0([
    p.unit.slice(0, 56),
    addressData(p.address),
    unit.slice(0, 56),
    unit.slice(56),
    micro(t.price),
    t.capacity!,
    t.closes,
  ]);
};
const entryData = (s: Support) => mConStr0([addressData(s.address), s.amount]);
const sum = (rows: Support[]) => rows.reduce((n, e) => n + e.amount, 0);

function headOutput(p: Launch, escrow: string, open: number, sponsors: Support[]) {
  const token = unitOf(p.terms),
    ada = (open === 3 ? 2n : 1n) * reserve + (token ? returnAda * BigInt(sponsors.length) : 0n);
  return output({
    label: "head",
    address: escrow,
    value: { ...value(token, ada, BigInt(sum(sponsors))), [p.unit]: 1n },
    datum: { type: "inline", data: mConStr0([rulesData(p), open, sponsors.map(entryData)]) },
  });
}
function headState(p: Launch, live: Map<string, UTxO>) {
  const tip = [...live.values()].find((u) =>
    u.output.amount.some((a) => a.unit === p.unit && a.quantity === "1"),
  );
  if (!tip) return { tip, open: 0, sponsors: [] as Support[] };
  const data = deserializeDatum<Node>(tip.output.plutusData!);
  const sponsors = data.fields[2].list.map((s) => ({
    address: addressFromData(s.fields[0]),
    amount: Number(s.fields[1].int),
  }));
  return { tip, open: Number(data.fields[1].int), sponsors };
}
const pending = (e: FlexRecord) => !e.observed && Date.now() - e.created < 360000;
function seatRows(rows: FlexRecord[]) {
  return rows
    .filter((e) => e.action === "flexJoin")
    .flatMap((e) =>
      e.proof.map((r) => ({
        ref: id(r),
        address: e.address,
        owner: key(e.address),
        quantity: e.together === false ? 1 : (e.quantity ?? 1),
        choices: e.choices!,
      })),
    );
}
export function flexView(plan: FlexRecord, records: FlexRecord[], live: Map<string, UTxO>, now: number) {
  const p = plan as Launch,
    children = records.filter((r) => r.parent === p.hash),
    done = children.filter((r) => r.observed);
  const { tip, open, sponsors } = headState(p, live);
  const available = slots.filter((s) => (open & bit(s)) !== 0),
    capacity = p.terms.capacity!;
  const rows = seatRows(done),
    seats = rows.filter((s) => live.has(s.ref));
  const offers = (items: typeof seats) =>
    items
      .map((s) => ({
        ref: s.ref,
        quantity: s.quantity,
        accepts: s.choices.filter((k) => available.includes(k)),
      }))
      .filter((s) => s.accepts.length);
  const rosters = matchSessions(offers(seats), capacity);
  const room = openings(
    [...offers(seats), ...offers(seatRows(children.filter(pending)))],
    available,
    capacity,
  );
  const pastSeats = rows
    .filter((s) => !live.has(s.ref))
    .map((s) => {
      const spend = done.find((e) => e.consumed?.includes(s.ref));
      return {
        ...s,
        outcome:
          spend?.action === "flexRefund" ? "refund" : spend?.action === "flexSettle" ? "settle" : undefined,
        receipt: spend?.hash,
        session: spend?.slot,
      };
    });
  return {
    hash: p.hash,
    terms: p.terms,
    venue: p.address,
    hostKey: key(p.address),
    partySeats: true,
    sharedReserve: true,
    feeBps: 100,
    expired: now >= p.terms.closes,
    room,
    headRef: tip ? id(tip.input) : undefined,
    open,
    sponsors,
    sponsorshipOpen: open === 3 && sponsors.length < 10 && now < p.terms.closes,
    sponsorHistory: done
      .filter((e) => e.action === "flexSponsor")
      .map((e) => ({ address: e.address, amount: e.support! * 1e6 })),
    slots: slots.map((slot) => {
      const result = done.find((e) => e.action === "flexSettle" && e.slot === slot);
      return {
        slot,
        ref: p.hash + "/" + slot,
        open: available.includes(slot),
        joinable: available.includes(slot) && room[slot] > 0,
        roster: rosters[slot],
        outcome: result ? "settle" : done.some((e) => e.action === "flexClose") ? "refund" : undefined,
        receipt: result?.hash,
      };
    }),
    seats,
    pastSeats,
    bundleRecovery: true,
  };
}
export function validateFlexJoin(
  view: ReturnType<typeof flexView>,
  choices: Session[],
  quantity: number,
  together: boolean,
) {
  must(
    Array.isArray(choices) &&
      choices.length >= 1 &&
      choices.length <= 2 &&
      new Set(choices).size === choices.length &&
      choices.every((s) => slots.includes(s) && view.room[s] > 0),
    "Choose an available session.",
  );
  const room = view.room,
    limit =
      choices.length === 1 ? room[choices[0]] : together ? Math.max(room.early, room.late) : room.eitherSplit;
  must(
    typeof together === "boolean" && Number.isInteger(quantity) && quantity >= 1 && quantity <= limit,
    "There are too few seats for this party. Refresh availability.",
  );
}
type Context = {
  req: Request;
  address: string;
  provider: GiftCardProvider & { fetchProtocolParameters(): Promise<{ coinsPerUtxoSize: number }> };
  wallet: TxWallet;
  script: { code: string; version: typeof LANGUAGE_VERSION };
  escrow: string;
  deployment: SettingsDeployment;
  treasury: string;
  funding: UTxO[];
  reserved: UTxO[];
  balance?: UTxO;
  live: Map<string, UTxO>;
  plan?: FlexRecord;
  records: FlexRecord[];
  now: number;
  network: NetworkInput;
};
type Result = { built: BuiltTx; summary: string; labels: string[]; event: Partial<FlexRecord> };
export async function buildFlexible(c: Context): Promise<Result> {
  const { req, address, provider, network, script, escrow, now } = c,
    action = req.action;
  const builder = new TxBuilder({ provider, network }),
    opts = { payer: c.wallet };
  const collateralInputs = c.reserved.map((utxo) => collateral({ utxo }));
  const time = (expiry?: number) =>
    validity({ from: now, until: Math.min(now + 240000, expiry === undefined ? Infinity : expiry - 2000) });
  const settings = new ProtocolSettings({ provider, network, wallet: c.wallet, deployment: c.deployment });
  const readSettings = async () => {
    const s = await settings.fetch();
    must(!s.state.paused, "Payouts and new commitments are paused. Expired refunds are available.");
    return referenceInput({ utxo: s.utxo });
  };
  const minimum = async (a: string, v: Record<string, bigint>) =>
    getUtxoMinLovelace(
      { address: a, amount: Object.entries(v).map(([unit, n]) => ({ unit, quantity: String(n) })) },
      (await provider.fetchProtocolParameters()).coinsPerUtxoSize,
    );
  if (action === "flexCreate") {
    const cur = req.terms?.currency ?? "tADA";
    must(cur === "tADA" || isStableCurrency(cur), "Choose a supported Preprod currency.");
    let terms: Terms;
    try {
      const { title, place, category, price, capacity, early, late, closes } = createPlan(
        address,
        req.terms,
        now,
      );
      terms = { title, place, category, price, capacity, early, late, closes, currency: cur };
    } catch {
      throw new UserError("Check the activity, capacity, times and price.");
    }
    must(
      terms.price >= 5 && terms.closes > now + 300000,
      "Choose a price of at least 5 and leave five minutes for registration.",
    );
    await readSettings();
    const seed = c.funding.reduce((largest, u) =>
      amountOf(u, "lovelace") > amountOf(largest, "lovelace") ? u : largest,
    ).input;
    const policy = markerScript(seed, badge),
      unit = resolveScriptHash(policy.code, policy.version) + badge;
    const launch = { address, terms, seed, unit } as Launch;
    const built = await builder.build(
      [
        ...collateralInputs,
        spend.pubKey({ utxo: c.funding.find((u) => id(u.input) === id(seed))! }),
        mint.plutus({ script: policy, assets: { [badge]: 1n }, redeemer: { data: mConStr0([]) } }),
        guard.pubKey({ address }),
        headOutput(launch, escrow, 3, []),
        time(terms.closes),
      ],
      opts,
    );
    return {
      built,
      event: { terms, seed, unit },
      labels: ["head"],
      summary: `Lock 6 tADA for both dates. Each full session returns 3 tADA. Guests pledge ${terms.price} ${cur} per seat. The first payout includes all sponsorships.`,
    };
  }
  must(c.plan?.unit && c.plan.terms, "Open a published two-date pledge.");
  const p = c.plan as Launch,
    t = p.terms,
    token = unitOf(t),
    currency = meetupCurrency(t);
  const view = flexView(p, c.records, c.live, now),
    { tip, open, sponsors } = headState(p, c.live);
  const carry = token ? returnAda : 0n;
  const event: Partial<FlexRecord> = { parent: p.hash };
  const spending = (u: UTxO, data: ReturnType<typeof mConStr>) =>
    spend.plutus({ utxo: u, script, redeemer: { data } });
  const pay = (address: string, ada: bigint, units: bigint, label?: string) =>
    output({ label, address, value: value(token, ada, units) });
  const burn = () =>
    mint.plutus({
      script: markerScript(p.seed, badge),
      assets: { [badge]: -1n },
      redeemer: { data: mConStr1([]) },
    });
  if (action === "flexRefund") {
    must(view.expired, "Wait for bookings to close.");
    const refs = req.targets ?? [req.target];
    must(
      Array.isArray(refs) && refs.length > 0 && refs.length <= 24 && new Set(refs).size === refs.length,
      "Choose distinct unspent seat deposits.",
    );
    const claims = refs.map((r) => {
      const seat = view.seats.find((s) => s.ref === r);
      must(seat && seat.owner === key(address), "Only the original wallet can reclaim these seats.");
      return seat;
    });
    const recipient = claims[0].address;
    must(
      claims.every((s) => s.address === recipient),
      "Group recoveries by their original receiving address.",
    );
    const units = micro(claims.reduce((n, s) => n + s.quantity * t.price, 0));
    const built = await builder.build(
      [
        ...collateralInputs,
        ...claims.map((s) => spending(c.live.get(s.ref)!, mConStr2([]))),
        guard.pubKey({ address }),
        pay(recipient, carry * BigInt(claims.length), units, "return"),
        time(),
      ],
      opts,
    );
    return {
      built,
      event: { ...event, consumed: refs },
      labels: ["return"],
      summary: "Recover your selected seats and any attached ADA. No protocol fee.",
    };
  }
  must(tip, "The event has already closed or is awaiting confirmation. Refresh availability.");
  const head = id(tip.input);
  if (action === "flexClose") {
    must(view.expired, "Wait for bookings to close.");
    const built = await builder.build(
      [
        ...collateralInputs,
        spending(tip, mConStr(3, [])),
        burn(),
        pay(p.address, open === 3 ? 2n * reserve : reserve, 0n, "return"),
        ...sponsors.map((s) => pay(s.address, carry, BigInt(s.amount))),
        time(),
      ],
      opts,
    );
    return {
      built,
      event: { ...event, consumed: [head] },
      labels: ["return"],
      summary: `Return the remaining ${open === 3 ? 6 : 3} tADA reserve to the host and all ${sum(sponsors) / 1e6} ${currency} of unused support to the sponsors. Each unspent seat remains recoverable by its owner.`,
    };
  }
  must(t.closes > now + 45000, "Registration has closed or is about to close.");
  const settingsInput = await readSettings();
  if (action === "flexSponsor" || action === "flexJoin") {
    const sponsoring = action === "flexSponsor",
      quantity = req.quantity ?? 1,
      together = req.together ?? true;
    if (sponsoring)
      must(
        view.sponsorshipOpen &&
          Number.isSafeInteger(req.support) &&
          req.support! >= 5 &&
          req.support! <= 10000,
        "Choose sponsorship of 5–10,000 before the first payout.",
      );
    else validateFlexJoin(view, req.choices, quantity, together);
    const units = micro(sponsoring ? req.support! : quantity * t.price);
    if (token) {
      const available = c.funding.reduce((n, u) => n + amountOf(u, token), 0n);
      if (units > available)
        throw new ContributionFundingError(
          `You need ${formatToken(String(units - available))} more ${currency}.`,
          currency,
        );
    }
    if (sponsoring) {
      const entry = { address, amount: Number(units) };
      const built = await builder.build(
        [
          ...collateralInputs,
          spending(tip, mConStr1([entryData(entry)])),
          guard.pubKey({ address }),
          settingsInput,
          headOutput(p, escrow, 3, [entry, ...sponsors]),
          time(t.closes),
        ],
        opts,
      );
      return {
        built,
        event: { ...event, support: req.support, consumed: [head] },
        labels: ["head"],
        summary: `Back either date with ${req.support} ${currency}. You reserve no seats. The first full session collects the sponsorship. Unused support can be returned after the deadline.`,
      };
    }
    const labels = Array.from({ length: together ? 1 : quantity }, (_, i) => "seat" + i),
      party = together ? quantity : 1;
    const allowed = req.choices.reduce((n, s) => n | bit(s), 0);
    const built = await builder.build(
      [
        referenceInput({ utxo: tip }),
        ...labels.map((label) =>
          output({
            label,
            address: escrow,
            value: value(token, carry, micro(party * t.price)),
            datum: {
              type: "inline",
              data: mConStr1([p.unit.slice(0, 56), t.closes, addressData(address), allowed, party]),
            },
          }),
        ),
        time(t.closes),
      ],
      opts,
    );
    return {
      built,
      event: { ...event, reviewHead: head, choices: req.choices, quantity, together },
      labels,
      summary:
        `Lock ${quantity * t.price} ${currency} for ${quantity} seat(s).` +
        (token ? ` Each of the ${labels.length} deposits includes 2 refundable tADA.` : ""),
    };
  }
  const slot = req.slot;
  must(slots.includes(slot), "Choose a session.");
  const group = view.slots.find((s) => s.slot === slot);
  must(group?.open && group.roster.length, "This session needs a full group.");
  const seats = group.roster
    .map((r) => view.seats.find((s) => s.ref === r)!)
    .sort((a, b) => {
      const x = c.live.get(a.ref)!.input,
        y = c.live.get(b.ref)!.input;
      return x.txHash.localeCompare(y.txHash) || x.outputIndex - y.outputIndex;
    });
  const gross = micro(t.capacity! * t.price) + BigInt(sum(sponsors)),
    fee = gross / 100n,
    combined = key(p.address) === key(c.treasury);
  const actionData = mConStr0([refData(tip.input), bit(slot)]);
  const payouts = [pay(p.address, reserve, combined ? gross : gross - fee, "payout")];
  const extras = [];
  let feeAda = 0n;
  if (!combined) {
    const min = await minimum(c.treasury, value(token, token ? returnAda : 0n, fee));
    if (!token && fee < min) {
      must(
        c.balance,
        "The Settings wallet must open the two-date fee balance before a small tADA payout. No additional host reserve is required.",
      );
      extras.push(spending(c.balance, actionData));
      payouts.push(
        output({
          label: "balance",
          address: escrow,
          value: { lovelace: amountOf(c.balance, "lovelace") + fee },
          datum: { type: "inline", data: mConStr2([]) },
        }),
      );
    } else {
      feeAda = token ? min : 0n;
      payouts.push(pay(c.treasury, feeAda, fee, "fee"));
    }
  }
  if (open === 3) payouts.push(headOutput(p, escrow, 3 - bit(slot), []));
  else extras.push(burn());
  if (token) for (const guest of [...sponsors, ...seats]) payouts.push(pay(guest.address, carry, 0n));
  const built = await builder.build(
    [
      ...collateralInputs,
      spending(tip, actionData),
      ...seats.map((s) => spending(c.live.get(s.ref)!, actionData)),
      ...extras,
      settingsInput,
      ...payouts,
      time(t.closes),
    ],
    opts,
  );
  return {
    built,
    event: { ...event, slot, consumed: [head, ...seats.map((s) => s.ref)] },
    labels: open === 3 ? ["head"] : ["payout"],
    summary:
      `Pay the ${slot} session. ${formatToken(String(gross - fee))} ${currency} to the host and ${formatToken(String(fee))} ${currency} to Pledge. Return 3 tADA of the host reserve.` +
      (sponsors.length ? ` Includes ${sum(sponsors) / 1e6} ${currency} from sponsors.` : "") +
      (feeAda
        ? ` Your wallet supplies ${formatToken(String(feeAda))} tADA for the separate token fee output.`
        : ""),
  };
}
