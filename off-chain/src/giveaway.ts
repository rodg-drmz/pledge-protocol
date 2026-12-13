import {
  collateral,
  core,
  deserializeAddress,
  deserializeDatum,
  guard,
  mConStr,
  mConStr0,
  mConStr1,
  mint,
  output,
  referenceInput,
  resolveScriptHash,
  spend,
  stringToHex,
  TxBuilder,
  validity,
  type UTxO,
} from "@meshsdk/core";
import {
  addressData,
  addressFromData,
  buildMeetup,
  ContributionFundingError,
  markerScript,
  UserError,
  type Node,
} from "./meetup.js";
import { tokenUnits, formatToken } from "./meetup-currency.js";
import { ProtocolSettings } from "./settings.js";

const currency = "Demo tUSDM" as const;
const token = tokenUnits[currency],
  marker = stringToHex("Giveaway"),
  reserve = 4_000_000n,
  float = 2_000_000n;
const actions = ["boxCreate", "boxJoin", "boxClaim", "boxPay", "boxCancel", "boxReturn"] as const;
export type BoxAction = (typeof actions)[number];
export const isBoxAction = (a: string): a is BoxAction => actions.some((x) => x === a);
export type BoxTerms = {
  kind: "giveaway";
  currency: typeof currency;
  title: string;
  place: string;
  category: "Networking";
  boxA: string;
  boxB: string;
  capA: number;
  capB: number;
  buyer: string;
  reviewer: string;
  closes: number;
  confirmBy: number;
};
type Entry = { address: string; choice: number; amount: number };
type Snapshot = { entries: Entry[]; receiptHash: string; price: number };
type Ref = UTxO["input"];
export type BoxRecord = {
  action: string;
  hash: string;
  address: string;
  observed?: number;
  parent?: string;
  boxTerms?: BoxTerms;
  seed?: Ref;
  unit?: string;
  boxSnapshot?: Snapshot;
};
type Launch = BoxRecord & { boxTerms: BoxTerms; seed: Ref; unit: string };
const key = (a: string) => deserializeAddress(a).pubKeyHash;
const ref = (r: Ref) => r.txHash + "#" + r.outputIndex;
const gross = (net: number) => net + Math.floor(net / 99);
const micros = (v: number) => Math.round(v * 1e6);
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new UserError(message);
}
function price(v: unknown) {
  return (
    typeof v === "number" &&
    v >= 1 &&
    v <= 10000 &&
    Number.isSafeInteger(Math.round(v * 100)) &&
    Math.abs(v * 100 - Math.round(v * 100)) < 1e-7
  );
}
function validAddress(a: string) {
  try {
    return /^(?:[024]0[0-9a-f]{112}|60[0-9a-f]{56})$/.test(core.Address.fromBech32(a).toBytes());
  } catch {
    return false;
  }
}
function validate(t: BoxTerms, now: number): BoxTerms {
  check(t?.kind === "giveaway" && t.currency === currency, "Choose Pledge Demo tUSDM for this giveaway.");
  check(
    [t.title, t.place, t.boxA, t.boxB].every(
      (s) => typeof s === "string" && s.trim().length && Buffer.byteLength(s) <= 64,
    ),
    "Use a name, location and two box names of up to 64 bytes each.",
  );
  check(
    t.boxA.trim().toLowerCase() !== t.boxB.trim().toLowerCase() && price(t.capA) && price(t.capB),
    "Choose two distinct boxes. Each purchase limit must be 1–10,000 with at most two decimal places.",
  );
  check(
    validAddress(t.buyer) && validAddress(t.reviewer) && key(t.buyer) !== key(t.reviewer),
    "Choose two different Preprod payment wallets for the buyer and receipt reviewer.",
  );
  check(
    Number.isSafeInteger(t.closes) &&
      Number.isSafeInteger(t.confirmBy) &&
      t.closes >= now + 300000 &&
      t.confirmBy >= t.closes + 300000,
    "Allow at least five minutes for pledging and five more for purchase confirmation.",
  );
  return {
    kind: "giveaway",
    currency,
    title: t.title.trim(),
    place: t.place.trim(),
    category: "Networking",
    boxA: t.boxA.trim(),
    boxB: t.boxB.trim(),
    capA: t.capA,
    capB: t.capB,
    buyer: t.buyer,
    reviewer: t.reviewer,
    closes: t.closes,
    confirmBy: t.confirmBy,
  };
}
const entryData = (e: Entry) => mConStr0([addressData(e.address), e.choice, e.amount]);
function stateOutput(plan: Launch, s: Snapshot, escrow: string) {
  const t = plan.boxTerms;
  const terms = mConStr0([
    plan.unit.slice(0, 56),
    addressData(plan.address),
    addressData(t.buyer),
    key(t.reviewer),
    stringToHex(t.boxA),
    stringToHex(t.boxB),
    micros(t.capA),
    micros(t.capB),
    t.closes,
    t.confirmBy,
  ]);
  const total = s.entries.reduce((a, e) => a + e.amount, 0);
  const value: Record<string, bigint> = {
    lovelace: reserve + float * BigInt(s.entries.length),
    [plan.unit]: 1n,
  };
  if (total) value[token] = BigInt(total);
  return output({
    label: "giveaway",
    address: escrow,
    value,
    datum: { type: "inline", data: mConStr0([terms, s.entries.map(entryData), s.receiptHash, s.price]) },
  });
}
const empty = (): Snapshot => ({ entries: [], price: 0, receiptHash: "" });
function snapshot(utxo: UTxO): Snapshot {
  const [, entries, digest, cost] = deserializeDatum<Node>(utxo.output.plutusData!).fields;
  return {
    entries: entries.list.map((e) => ({
      address: addressFromData(e.fields[0]),
      choice: Number(e.fields[1].int),
      amount: Number(e.fields[2].int),
    })),
    receiptHash: digest.bytes,
    price: Number(cost.int),
  };
}
export function boxView(record: BoxRecord, records: BoxRecord[], live: Map<string, UTxO>, now: number) {
  const p = record as Launch,
    t = p.boxTerms;
  const final = records.find(
    (r) => r.parent === p.hash && r.observed && ["boxPay", "boxCancel", "boxReturn"].includes(r.action),
  );
  const tip = [...live.values()].find((u) =>
    u.output.amount.some((a) => a.unit === p.unit && a.quantity === "1"),
  );
  const s = tip ? snapshot(tip) : (final?.boxSnapshot ?? empty());
  const totals = [0, 0, 0];
  for (const e of s.entries) totals[e.choice] += e.amount;
  const targets = [gross(micros(t.capA)), gross(micros(t.capB))];
  const [a, b] = targets.map((goal, i) => totals[i] + totals[2] >= goal);
  const winner = a && (!b || totals[0] >= totals[1]) ? 0 : b ? 1 : -1;
  const phase = final
    ? final.action === "boxPay"
      ? "paid"
      : final.action === "boxCancel"
        ? "cancelled"
        : "returned"
    : !tip
      ? "unavailable"
      : now < t.closes
        ? "open"
        : now >= t.confirmBy || winner < 0
          ? "returnable"
          : s.price
            ? "review"
            : "purchase";
  return {
    hash: p.hash,
    terms: t,
    venue: p.address,
    hostKey: key(p.address),
    buyerKey: key(t.buyer),
    reviewerKey: key(t.reviewer),
    feeBps: 100,
    ...s,
    phase,
    totals,
    targets,
    winner,
    stateRef: tip ? ref(tip.input) : undefined,
    receipt: final?.hash,
  };
}
type Context = Pick<
  Parameters<typeof buildMeetup>[0],
  | "now"
  | "wallet"
  | "provider"
  | "deployment"
  | "script"
  | "escrow"
  | "address"
  | "eligible"
  | "reserved"
  | "treasury"
  | "live"
> & {
  action: BoxAction;
  terms?: BoxTerms;
  choice?: number;
  support?: number;
  receiptHash?: string;
  plan?: BoxRecord;
  records: BoxRecord[];
};
export async function buildBox(c: Context) {
  const { address, now, action } = c;
  const builder = new TxBuilder({ provider: c.provider, network: "preprod" }),
    opts = { payer: c.wallet };
  const settings = new ProtocolSettings({
    provider: c.provider,
    wallet: c.wallet,
    network: "preprod",
    deployment: c.deployment,
  });
  const collateralInputs = (c.reserved ?? []).map((utxo) => collateral({ utxo }));
  const signature = guard.pubKey({ address });
  const window = (end = now + 240000) => validity({ from: now, until: Math.min(now + 240000, end - 2000) });
  if (action === "boxCreate") {
    const t = validate(c.terms!, now);
    check(!(await settings.fetch()).state.paused, "Publishing is paused.");
    check(c.eligible.length, "Use a funded Preprod wallet to launch.");
    const ada = (u: UTxO) => BigInt(u.output.amount.find((a) => a.unit === "lovelace")!.quantity);
    const input = c.eligible.reduce((x, y) => (ada(x) >= ada(y) ? x : y));
    const policy = markerScript(input.input, marker),
      unit = resolveScriptHash(policy.code, policy.version) + marker;
    const event = { boxTerms: t, address, unit, seed: input.input };
    const built = await builder.build(
      [
        ...collateralInputs,
        spend.pubKey({ utxo: input }),
        signature,
        mint.plutus({ script: policy, assets: { [marker]: 1n }, redeemer: { data: mConStr0([]) } }),
        stateOutput({ ...event, hash: "", action }, empty(), c.escrow),
        window(t.closes),
      ],
      opts,
    );
    return {
      built,
      event,
      labels: ["giveaway"],
      summary:
        "Publish " +
        t.title +
        " with a refundable 4 tADA reserve. Supporters choose " +
        t.boxA +
        ", " +
        t.boxB +
        ", or either. One box can be reimbursed.",
    };
  }
  check(c.plan?.boxTerms, "Open a confirmed giveaway invite.");
  const plan = c.plan as Launch,
    t = plan.boxTerms,
    v = boxView(plan, c.records, c.live, now),
    tip = v.stateRef && c.live.get(v.stateRef);
  check(tip, "This giveaway has settled or is awaiting confirmation. Refresh the invite.");
  const event = { parent: plan.hash, consumed: [ref(tip.input)] };
  const state = (data: ReturnType<typeof mConStr>) =>
    spend.plutus({ utxo: tip, script: c.script, redeemer: { data } });
  const role = (a: string) => key(a) === key(address);
  if (action === "boxJoin") {
    check(
      v.phase === "open" && t.closes > now + 15000 && v.entries.length < 32,
      "Funding has closed or all 32 commitments have been used.",
    );
    check(
      Number.isInteger(c.choice) && c.choice! >= 0 && c.choice! <= 2 && price(c.support),
      "Choose a box and pledge 1–10,000 Demo tUSDM with at most two decimals.",
    );
    const e = { address, choice: c.choice!, amount: micros(c.support!) };
    const available = c.eligible
      .flatMap((u) => u.output.amount)
      .filter((a) => a.unit === token)
      .reduce((s, a) => s + BigInt(a.quantity), 0n);
    if (available < BigInt(e.amount))
      throw new ContributionFundingError(
        "Your wallet has " + formatToken(String(available)) + " Demo tUSDM available.",
        currency,
      );
    const active = await settings.fetch();
    check(!active.state.paused, "Pledging is paused.");
    const built = await builder.build(
      [
        ...collateralInputs,
        state(mConStr0([entryData(e)])),
        referenceInput({ utxo: active.utxo }),
        signature,
        stateOutput(plan, { ...v, entries: [e, ...v.entries] }, c.escrow),
        window(t.closes),
      ],
      opts,
    );
    return {
      built,
      event,
      labels: ["giveaway"],
      summary:
        "Pledge " +
        c.support +
        " Demo tUSDM to " +
        [t.boxA, t.boxB, "either box"][e.choice] +
        ". Unused support and your 2 tADA return at settlement.",
    };
  }
  const digest = c.receiptHash;
  if (action === "boxClaim") {
    check(
      v.phase === "purchase" && t.confirmBy > now + 15000 && role(t.buyer),
      "Only the designated buyer can submit a receipt for the funded box during its confirmation window.",
    );
    check(
      typeof digest === "string" &&
        /^[0-9a-f]{64}$/.test(digest) &&
        price(c.support) &&
        c.support! <= [t.capA, t.capB][v.winner],
      "Provide a receipt fingerprint and the actual cost within the winning box’s limit.",
    );
    const amount = micros(c.support!);
    const built = await builder.build(
      [
        ...collateralInputs,
        state(mConStr(1, [digest, amount])),
        signature,
        stateOutput(plan, { ...v, receiptHash: digest, price: amount }, c.escrow),
        window(t.confirmBy),
      ],
      opts,
    );
    return {
      built,
      event,
      labels: ["giveaway"],
      summary:
        "Record the receipt fingerprint and request " +
        c.support +
        " Demo tUSDM. The reviewer must approve before the deadline.",
    };
  }
  const pay = action === "boxPay";
  if (pay)
    check(
      v.phase === "review" && role(t.reviewer) && digest === v.receiptHash && t.confirmBy > now + 15000,
      "The named reviewer must check the matching receipt before the reimbursement deadline.",
    );
  if (action === "boxReturn")
    check(
      v.phase === "returnable",
      "Full public refunds open at a missed funding or reimbursement deadline.",
    );
  if (action === "boxCancel") check(role(plan.address), "Only the organizer can cancel.");
  const active = pay ? await settings.fetch() : undefined;
  check(!active?.state.paused, "Reimbursements are paused. Refunds remain available.");
  const parts = [
    ...(active ? [referenceInput({ utxo: active.utxo })] : []),
    ...collateralInputs,
    state(mConStr(pay ? 2 : action === "boxCancel" ? 3 : 4, [])),
    signature,
    mint.plutus({
      script: markerScript(plan.seed, marker),
      assets: { [marker]: -1n },
      redeemer: { data: mConStr1([]) },
    }),
    output({ label: "host", address: plan.address, value: { lovelace: reserve } }),
  ];
  let dedicated = 0,
    flexible = 0;
  if (pay) {
    const cost = gross(v.price);
    dedicated = Math.min(cost, v.totals[v.winner]);
    flexible = cost - dedicated;
    parts.push(
      output({ address: t.buyer, value: { lovelace: float, [token]: BigInt(v.price) } }),
      output({ address: c.treasury, value: { lovelace: float, [token]: BigInt(cost - v.price) } }),
    );
  }
  for (const e of [...v.entries].reverse()) {
    const used = Math.min(e.amount, e.choice === v.winner ? dedicated : e.choice === 2 ? flexible : 0);
    if (e.choice === v.winner) dedicated -= used;
    else if (e.choice === 2) flexible -= used;
    const value: Record<string, bigint> = { lovelace: float };
    if (e.amount > used) value[token] = BigInt(e.amount - used);
    parts.push(output({ address: e.address, value }));
  }
  const built = await builder.build([...parts, window(pay ? t.confirmBy : undefined)], opts);
  return {
    built,
    event: { ...event, boxSnapshot: { entries: v.entries, receiptHash: v.receiptHash, price: v.price } },
    labels: ["host"],
    summary: pay
      ? "Reimburse the buyer " +
        formatToken(String(v.price)) +
        " Demo tUSDM. Protocol fee " +
        formatToken(String(gross(v.price) - v.price)) +
        " Demo tUSDM. Return all unused support and reserves. Your wallet supplies 4 tADA for the buyer and fee outputs."
      : "Return every pledge and all refundable tADA. No protocol fee.",
  };
}
