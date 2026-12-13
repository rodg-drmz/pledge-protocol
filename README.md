# Pledge Protocol

Pledge helps a group fund a plan together. A host shares an invite, guests reserve seats or sponsor the event, and the host gets paid when the published conditions are met. For a plan with two possible dates, one deposit can back either date. If it goes unused, the guest can reclaim it after bookings close.

**Try it on Cardano Preprod.** Bring a Preprod wallet to join an event, or explore three simulations without connecting. The public pilot uses test funds. The host handles the actual venue reservation. [Open Pledge](https://pledge-preprod-production.up.railway.app/pledge/) · [Discover pledges](https://pledge-preprod-production.up.railway.app/pledge/#discover) · [Try the simulations](https://pledge-preprod-production.up.railway.app/pledge/#examples)

## Try Pledge

1. **Get test funds.** Open **How it Works → Get test funds** and connect a Cardano wallet set to Preprod. Claim the starter pack and wait for its receipt. The faucet sends **40 tADA** and **50 each** of Demo tUSDM, Demo tUSDCx and Demo tiUSD. Of the 40 tADA, 33 arrive as spending funds, 5 arrive separately for wallet collateral and 2 travel with the tokens. Each wallet payment key can claim once per rolling 24 hours, subject to stock and a pilot-wide limit of 20 claims in that window. [Open the faucet](https://pledge-preprod-production.up.railway.app/pledge/#faucet)
2. **Choose an invite.** Check its currency, price, dates and refund terms. Choose **Reserve seats** for your party or **Sponsor only** to contribute without attending, where offered. Select **Review and Pledge**, check the amount and network fee, then sign in your wallet. A script transaction may need separate ADA-only collateral, which the review shows alongside the fee. A submitted transaction has a receipt. The seat count updates once the coordinator observes the deposit on Preprod.
3. **Find or share the event.** **My Pledges** shows events tied to your connected wallet, with active events before past ones. **Saved** keeps bookmarks on this device. Inside an event, **Share invite** opens its QR code and copyable link. Anyone can open the link and read the terms before connecting. [My Pledges](https://pledge-preprod-production.up.railway.app/pledge/#mine)

### Community Giveaway

Open the [Community Giveaway template](https://pledge-preprod-production.up.railway.app/pledge/#community-giveaway) under **Discover pledges → Host from a template**. For a local trading-card giveaway, choose two boxes such as Mudwater Bored Ape Yacht Club and Pudgy Penguins, or enter VeeFriends. Each supporter pledges Pledge Demo tUSDM for one box or either. The pilot supports up to 32 contributions per giveaway. The organizer locks 4 refundable tADA. Each pledge adds 2 refundable tADA.

Set each box’s maximum purchase price, a funding deadline, a later reimbursement deadline, and two different Preprod wallets for the buyer and the receipt reviewer. A 1,300 Demo tUSDM purchase needs 1,313.131313 including the protocol fee. For a quick rehearsal, set each purchase limit to 20 and pledge 21. If both boxes qualify, dedicated support decides the winner. The first listed box wins a tie.

The buyer may front the purchase in dollars. Once funding closes, the buyer enters the actual price and selects a redacted receipt file for the winning box. Share that file privately with the reviewer. The app publishes only its SHA-256 fingerprint and amount. The reviewer checks the receipt and selects the identical file to approve reimbursement. Preprod pays in demo tokens, which have no dollar value.

Winning-box pledges are used first, then flexible pledges, oldest first in each group. One settlement reimburses the buyer, pays the 1% protocol fee, and returns excess or unused contributions and reserves. The reviewer supplies 4 tADA for the buyer and fee outputs, plus the network fee. The organizer can cancel before payout. If neither goal is met or reimbursement expires, anyone can submit a full refund with no protocol fee. A pledge supports the purchase of the giveaway box and confers no entry or prize rights.

### Public examples

These invites have real Preprod transactions behind them. Registration times below are Pacific. The invite shows current availability and deadlines in your local time. After registration closes, you can still inspect the record or host your own version from a template.

| Invite | What to try | Published terms |
| --- | --- | --- |
| [DRMZ Meetup at Hopnonymous](https://pledge-preprod-production.up.railway.app/pledge/invite/4ee4feb496e999d6a8de43404fc349f11589bd536b8ce305d57ec67e127ff9ac) | Reserve a seat with tADA or sponsor the Meetup. | 10 tADA per seat. The host needs 20 seats and can accept 30. Registration closes Dec 13, 2026 at 9:30 a.m. |
| [DRMZ Tester Meetup · Demo tUSDM](https://pledge-preprod-production.up.railway.app/pledge/invite/c50b533c186e9c8df366cfb06695a3cd1996a127354cd285911be4116665d9e2) | Use the demo tokens from the starter pack. Try reserving two seats for a couple or sponsoring without taking a seat. | 10 Demo tUSDM per seat. Four seats meet the minimum and 30 is the capacity. Registration closes Dec 19, 2026 at 5 p.m. |
| [Pottery Workshop in North Park](https://pledge-preprod-production.up.railway.app/pledge/invite/75cb3d791c76b2f8d3d76da6c268f0a40985a6ef73102ed59d349e0937474333) | Choose an early session, a late session or either time on an earlier seat-only invite. | 12 tADA per seat, four seats per session. Registration closes Dec 13, 2026 at 3:19 p.m. |

## Host a pledge

In **Discover Pledges**, select **Create a Pledge**, or open **San Diego Meetup**, **Pickleball Doubles** or another card under **Host from a template**. Set the venue, category, dates, currency and seat price. Review the reserve and sign. Once the launch is observed, share the event’s invite. To try two-date sponsorship with a friend, choose **Two possible dates** and **Demo tUSDM**, then have your friend open the invite and select **Sponsor only**.

| | Single-date Meetup | Two possible dates |
| --- | --- | --- |
| What qualifies | The host sets a minimum number of seats or a funding goal, with capacity for up to 30 seats. Sponsorships count toward a funding goal and reserve zero seats. | The host sets 2–12 seats per session. Each date needs its own full group of eligible seats. |
| Host reserve | 3 refundable tADA. | 6 refundable tADA across both dates. Each successful session returns 3 tADA. |
| Who can trigger payout | The host wallet can confirm a qualifying event after registration closes and before the confirmation deadline. | Anyone can submit a full eligible session before bookings close. The sessions pay in sequence. The first payout includes all sponsorships. |
| If the plan falls through | Before payout, the host can cancel and refund everyone in one transaction. Anyone can trigger the returns after a missed goal or confirmation deadline. | Seat deposits stay committed until payout or the booking deadline. After that deadline, anyone can return unused sponsorships and remaining reserves. Each seat owner can recover unused deposits from **My Pledges**. |

Each new event uses **one currency** for seats, sponsorships and the 1% protocol fee. Choose tADA, one of the three Pledge demo tokens, or issuer tUSDM or tUSDCx. For issuer events, the wallet needs the exact issuer asset. New events accept up to ten sponsorship contributions. Earlier invites keep the rules their participants signed.

**Fees and refunds.** On a successful payout, 99% of the pledged amount goes to the host and 1% goes to Pledge. Refunds carry zero protocol fee. The submitting wallet pays the Cardano network fee. For token payouts it may also supply the minimum tADA for a separate treasury output. Each stablecoin contribution includes 2 refundable tADA per deposit output. Reserving two 10-token seats together therefore locks 20 tokens plus 2 tADA. All new two-date pledges share one 2 tADA balance for small protocol fees. The pilot has already funded it, so each new host supplies just the 6 tADA reserve plus the network fee. [Fee balance receipt](https://preprod.cardanoscan.io/transaction/b3ee2eec50fb384f2fac1092798520b082ffdfcb342cf9c92efb09993e14c11c)

**What “either time” buys you.** Suppose two sailings each have three people and need a fourth. Your single flexible deposit can fill either sailing. Cardano’s extended UTXO (eUTXO) model records that deposit as a separate output with rules for spending it. Once one sailing uses it, the other needs another eligible deposit. Two friends can also pledge together and require both seats on the same sailing, or allow their seats to split across sessions. [Try Sunset Sailing](https://pledge-preprod-production.up.railway.app/pledge/#sailing-example)

## Check the DRMZ Preprod pilot

The **Try a pledge** simulations on How it Works use browser-only funds. **Sunset Sailing** demonstrates either-time matching, **Pickleball Doubles** follows a host payout through to the host’s booking step, and **Pottery Workshop** lets you advance to the deadline and reclaim a deposit. The **See what happened on Preprod** cards below them show actual outcomes. [How it Works](https://pledge-preprod-production.up.railway.app/pledge/#how)

| Recorded Preprod outcome | What the receipt shows |
| --- | --- |
| [Two-seat guest pledge](https://preprod.cardanoscan.io/transaction/95700f377d8749cb9cadc0c73eb71f842c3571862ddd4eb1ce25d72ad0bad345) → [host payout](https://preprod.cardanoscan.io/transaction/afebbd665f5f83f1720d6a4f4d7487118d476ebafa3e429cace7d156468ae870) | Two seats raised 20 Demo tUSDM. The host received 19.80 Demo tUSDM and its 3 tADA reserve. The treasury received 0.20 Demo tUSDM. The guest got the attached 2 tADA back. |
| [Host cancellation and guest refund](https://preprod.cardanoscan.io/transaction/3c025232bc5a2f51578c94bfe3a69cb14762aa2e06f0f39612b73b30852a0817) | A separate Meetup returned 10 Demo tUSDM and 2 tADA to the guest, and the 3 tADA reserve to the host, in one transaction. |
| [Earlier Sunset Sailing deposit](https://preprod.cardanoscan.io/transaction/1c40ed8a51458da8446be198a42c34fd0a5b11c45ccda342f97f9488d2071ed8) → [recovery](https://preprod.cardanoscan.io/transaction/7d87bbc69e905bab72af69e917d4d8a65d314f4b17a0418604b62bf43ea5c9f1) | The owner recovered an unused 20 tADA flexible deposit after expiry. |

For **new sponsored two-date pledges**, automated ledger tests cover both payouts, paying sponsorships once and recovering unused deposits. A public transaction showing an independent guest sponsorship followed by its first-session payout is still an outstanding pilot milestone. The host books the venue and handles refunds requested after a completed payout. [Protection and contract references](https://pledge-preprod-production.up.railway.app/pledge/protection) · [Protocol specification](spec/pledge.md) · [Verification run for the tested app](https://github.com/rodg-drmz/pledge-protocol/actions/runs/49054362581)

<details>
<summary>Contract addresses and pilot history</summary>

| Reference | Cardanoscan Preprod |
| --- | --- |
| Sponsored two-date contract | [addr_test1wqpec6zgtr7vzjvfxdgs3hvqyesgyra3x3pqcra8335j6ughvs0lu](https://preprod.cardanoscan.io/address/addr_test1wqpec6zgtr7vzjvfxdgs3hvqyesgyra3x3pqcra8335j6ughvs0lu) |
| Shared two-date fee balance, initially 2 tADA | [Funding receipt](https://preprod.cardanoscan.io/transaction/b3ee2eec50fb384f2fac1092798520b082ffdfcb342cf9c92efb09993e14c11c) |
| Earlier party-seat contract address | [addr_test1wph68f72fskevh9mtje27vuyskx2ufkcrqw6uu6xwpnd4aqej0754](https://preprod.cardanoscan.io/address/addr_test1wph68f72fskevh9mtje27vuyskx2ufkcrqw6uu6xwpnd4aqej0754) |
| Single-date tADA Meetup contract | [addr_test1wpsl2qv4cfyh8qldcc53g7m4dk9u9hxvufk9uj6yhr0u04qnurspy](https://preprod.cardanoscan.io/address/addr_test1wpsl2qv4cfyh8qldcc53g7m4dk9u9hxvufk9uj6yhr0u04qnurspy) |
| Single-date issuer tUSDM Meetup contract | [addr_test1wpmwtc3gce64ztfjleygw2g60hvpqpdn8ds7n67dwp4tz2sufeh5l](https://preprod.cardanoscan.io/address/addr_test1wpmwtc3gce64ztfjleygw2g60hvpqpdn8ds7n67dwp4tz2sufeh5l) |
| Supported Preprod tUSDM policy and fungible asset name | [e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9](https://preprod.cardanoscan.io/tokenPolicy/e675b46e4d2242c991a8932a99db3044e80515ae14b4c4ccf6b3f4c9) · `0014df10745553444d` |
| DRMZ single-date Meetup marker policy | [2ec130e30ae423f04e1ada98e2614e571908ad90c716de9ca0c27072](https://preprod.cardanoscan.io/tokenPolicy/2ec130e30ae423f04e1ada98e2614e571908ad90c716de9ca0c27072) |
| Settings token policy | [daac5fb8bad6a51804b39f67bd47cd1c0b1bd1d23b5967dbd65a90d4](https://preprod.cardanoscan.io/tokenPolicy/daac5fb8bad6a51804b39f67bd47cd1c0b1bd1d23b5967dbd65a90d4) |
| Settings address | [addr_test1wrd2chachtt22xqykw0k0028e5wqkx736ga4je7m6edfp4qm0gr5x](https://preprod.cardanoscan.io/address/addr_test1wrd2chachtt22xqykw0k0028e5wqkx736ga4je7m6edfp4qm0gr5x) |

Network & receipts → Archived pledges contains the original zero-fee and earlier paid pilots. The original zero-fee escrow cleared its funds. The first four-seat paid escrow retains its 2 tADA base under its collection rule. [Original escrow](https://preprod.cardanoscan.io/address/addr_test1wr03em243e0vw8nsvy72lah4mm5dslkm65wn0dssfgm8fagl68psa) · [Four-seat balance receipt, output 2](https://preprod.cardanoscan.io/transaction/c09aa96d41d37dba4dacf6e354662e005295b42a77ab763440fb2ffa97e0b81b).

[Settings launch](https://preprod.cardanoscan.io/transaction/6c063a558fca58d1c410b085b006fc17bfa7db0690644fa88d2e1be908f1686e) · [Hopnonymous launch](https://preprod.cardanoscan.io/transaction/4ee4feb496e999d6a8de43404fc349f11589bd536b8ce305d57ec67e127ff9ac) · [Earlier two-date DRMZ Meetup](https://pledge-preprod-production.up.railway.app/pledge/invite/de6a076cd7ff8ce9826875cfb6e413e9c184f4110217ade1d5c1a5cb58b4cf27)

</details>

## Run locally

Testers can use the hosted app without installing developer tools or obtaining a provider key. For a local checkout, use Node.js 22, npm, just and Aiken v1.1.24. From the repository root, copy `.env.example` to `.env.local` if needed and set `DEMETER_API_KEY` to your Demeter Ogmios v6 **Preprod** port key. To share the public pilot’s invites and wallet reviews, set `PLEDGE_SHARED_PILOT_ORIGIN=https://pledge-preprod-production.up.railway.app` in that file. An independent checkout otherwise uses its own receipt registry.

```sh
npm ci --prefix off-chain
./pledge web
```

Open the local site in a browser with your Preprod wallet. The coordinator uses MeshJS and Demeter to prepare transactions and check outputs. Your wallet signs in its own interface. If submission is uncertain, check the receipt before retrying. [Local app](http://127.0.0.1:4173/preprod.html) · [User guide](https://pledge-preprod-production.up.railway.app/pledge/#guide)

### Reproduce the checks

Install Yaci DevKit 0.12.0 alongside the tools above. From the repository root, run the following after installing dependencies. The integration step starts a disposable Yaci devnet and runs the network test there. Leave ports 8080 and 10000 available.

```sh
just build
CARDANO_INIT_REQUIRE_DEVNET=1 just test
```

The [matcher](off-chain/src/match.ts) proposes eligible groups from distinct deposits. The [sponsored two-date validator](on-chain/validators/flexible.ak) enforces seat, sponsorship, payout and recovery rules. The [Preprod transaction tests](off-chain/src/preprod.test.ts) exercise the wallet flows. The [Yaci integration test](off-chain/src/contract.integration.test.ts) covers legacy settlement and recovery and host-signed Meetup cancellation. [Build and submission checklist](SUBMISSION.md)

<details>
<summary>Operating a standalone pilot</summary>

Deploy the repository-root Dockerfile on Railway Linux x86_64, with one coordinator and a persistent volume mounted at `/data`. Set `PLEDGE_PUBLIC_ORIGIN` to the HTTPS service origin, `PLEDGE_BIND_ADDRESS=0.0.0.0`, and `PLEDGE_DATA_DIR` to the registry directory on the volume. Supply the Demeter key server-side. An operator starting an independent pilot launches Settings once. The Settings wallet controls pause and fee collection. The optional `PLEDGE_INITIAL_REGISTRY` can seed observed public event records on first boot. Prepared wallet reviews are held in memory and can be rebuilt after a restart.

The registry tracks transactions submitted through its coordinator. Keep receipts, the faucet signing key and claim journal backed up privately. Preserve the compiled contract versions for existing invites. The coordinator checks whether tracked outputs are unspent and accepts wallets with up to 200 inputs.

Run `./pledge faucet` to check the public dispenser and its refill address. A 40 tADA starter pack requires at least 42 tADA in stock. The public dispenser can mint its demo tokens as it sends them. A dispenser with a different key also needs a supply of the canonical demo tokens. Network & receipts in the app exposes published references and earlier pilot history.

</details>

## Team and credits

Built by Rodrigo Gomez for DRMZ. [GitHub](https://github.com/rodg-drmz)

The initial commit preserves the cardano-init v0.6.1 scaffold with Aiken, MeshJS, Yaci and ContractsLibrary Settings. The upstream library is a preview and unaudited. Invite QR codes use Kazuhiko Arase’s MIT-licensed QR Code Generator. [Initial commit](https://github.com/rodg-drmz/pledge-protocol/commit/c4ea0193893820bc4622a52c2fae5345117f5132) · [cardano-init](https://github.com/input-output-hk/cardano-init) · [ContractsLibrary](https://github.com/input-output-hk/contracts-library) · [Generated example](spec/scaffold.md) · [QR Code Generator](https://github.com/kazuhikoarase/qrcode-generator)
