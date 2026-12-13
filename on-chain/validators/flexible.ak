use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{VerificationKeyHash}
use aiken/interval
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{AssetName, Assets, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Spend, Transaction,
}
use protocol_settings

// The event marker selects one authentic, moving head. Seat deposits stay separate.
pub type Rules {
  marker: PolicyId,
  host: Address,
  policy: PolicyId,
  name: AssetName,
  price: Int,
  capacity: Int,
  closes: Int,
}

pub type Support {
  recipient: Address,
  amount: Int,
}

pub type State {
  Event { rules: Rules, open: Int, sponsors: List<Support> }
  Seat {
    marker: PolicyId,
    closes: Int,
    recipient: Address,
    choices: Int,
    quantity: Int,
  }
  FeeBalance
}

pub type Action {
  Pay { head: OutputReference, date: Int }
  Back(Support)
  Recover
  Close
  Collect
}

const badge = "Flexible"

const reserve = 3_000_000

const carrier = 2_000_000

fn currency(r: Rules, ada: Int, units: Int) -> Assets {
  if r.policy == #"" {
    assets.from_lovelace(ada + units)
  } else {
    assets.from_lovelace(ada) |> assets.add(r.policy, r.name, units)
  }
}

fn ada_for(r: Rules) -> Int {
  if r.policy == #"" {
    0
  } else {
    carrier
  }
}

fn reserves(open: Int) -> Int {
  if open == 3 {
    2 * reserve
  } else {
    reserve
  }
}

fn support_total(entries: List<Support>) -> Int {
  list.foldl(entries, 0, fn(e, n) { n + e.amount })
}

fn event_value(r: Rules, open: Int, entries: List<Support>) -> Assets {
  currency(
    r,
    reserves(open) + ada_for(r) * list.length(entries),
    support_total(entries),
  )
    |> assets.add(r.marker, badge, 1)
}

fn signed(tx: Transaction, a: Address) -> Bool {
  expect VerificationKey(k) = a.payment_credential
  list.has(tx.extra_signatories, k)
}

fn state(i: Input) -> State {
  expect InlineDatum(raw) = i.output.datum
  expect s: State = raw
  s
}

fn locked(tx: Transaction) -> List<Input> {
  list.filter(
    tx.inputs,
    fn(i) {
      when i.output.address.payment_credential is {
        Script(_) -> True
        _ -> False
      }
    },
  )
}

fn pays(o: Output, a: Address, v: Assets) -> Bool {
  o.address == a && o.value == v
}

fn next(o: Output, a: Address, s: State, v: Assets) -> Bool {
  pays(o, a, v) && o.datum == InlineDatum(s) && o.reference_script == None
}

fn pay_support(
  r: Rules,
  entries: List<Support>,
  outs: List<Output>,
  refund: Bool,
) -> List<Output> {
  when entries is {
    [] -> outs
    [e, ..rest] ->
      if !refund && ada_for(r) == 0 {
        outs
      } else {
        expect [o, ..tail] = outs
        expect
          pays(
            o,
            e.recipient,
            currency(
              r,
              ada_for(r),
              if refund {
                e.amount
              } else {
                0
              },
            ),
          )
        pay_support(r, rest, tail, refund)
      }
  }
}

fn roster(r: Rules, date: Int, inputs: List<Input>, outs: List<Output>) -> Int {
  when inputs is {
    [] -> 0
    [i, ..rest] -> {
      expect Seat { marker, closes, recipient, choices, quantity } = state(i)
      expect
        marker == r.marker && closes == r.closes && (
          choices == 3 || choices == date
        ) && quantity > 0 && quantity <= r.capacity
      expect i.output.value == currency(r, ada_for(r), r.price * quantity)
      if ada_for(r) == 0 {
        quantity + roster(r, date, rest, outs)
      } else {
        expect [o, ..tail] = outs
        expect pays(o, recipient, assets.from_lovelace(carrier))
        quantity + roster(r, date, rest, tail)
      }
    }
  }
}

validator flexible(
  settings_policy: PolicyId,
  settings_name: AssetName,
  treasury: VerificationKeyHash,
) {
  spend(
    datum: Option<State>,
    action: Action,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(d) = datum
    expect Some(own) = transaction.find_input(tx.inputs, own_ref)
    let addr = own.output.address
    expect !interval.is_empty(tx.validity_range)
    when action is {
      Pay { head, date } -> {
        expect date == 1 || date == 2
        if head != own_ref {
          expect Some(anchor) = transaction.find_input(tx.inputs, head)
          let paying: Data = action
          anchor.output.address == addr && pairs.get_first(
            tx.redeemers,
            Spend(head),
          ) == Some(paying)
        } else {
          expect Event { rules: r, open, sponsors } = d
          expect open == 3 || open == date
          expect own.output.value == event_value(r, open, sponsors)
          expect interval.is_entirely_before(tx.validity_range, r.closes)
          expect
            !protocol_settings.read(tx, settings_policy, settings_name).pause_protocol
          let others = list.filter(
            locked(tx),
            fn(i) { i.output_reference != head },
          )
          expect list.all(others, fn(i) { i.output.address == addr })
          let (banks, seats) = list.partition(
            others,
            fn(i) { state(i) == FeeBalance },
          )
          let gross = r.price * r.capacity + support_total(sponsors)
          let fee = gross / 100
          expect fee > 0
          expect [host, ..outs] = tx.outputs
          let combined = r.host.payment_credential == VerificationKey(treasury)
          expect
            pays(
              host,
              r.host,
              currency(
                r,
                reserve,
                if combined {
                  gross
                } else {
                  gross - fee
                },
              ),
            )
          let after_fee = if combined {
            expect list.is_empty(banks)
            outs
          } else {
            expect [o, ..tail] = outs
            when banks is {
              [] -> {
                expect o.address.payment_credential == VerificationKey(treasury)
                // Token outputs carry their ledger minimum; ADA fees are exact.
                expect
                  if r.policy == #"" {
                    o.value == assets.from_lovelace(fee)
                  } else {
                    o.value == currency(r, assets.lovelace_of(o.value), fee)
                  }
              }
              [bank] -> {
                expect
                  r.policy == #"" && bank.output.value == assets.from_lovelace(
                    assets.lovelace_of(bank.output.value),
                  )
                expect
                  next(
                    o,
                    addr,
                    FeeBalance,
                    assets.merge(bank.output.value, assets.from_lovelace(fee)),
                  )
              }
              _ -> fail
            }
            tail
          }
          let guests = if open == 3 {
            expect assets.is_zero(tx.mint)
            expect [o, ..rest] = after_fee
            expect
              next(
                o,
                addr,
                Event { rules: r, open: 3 - date, sponsors: [] },
                event_value(r, 3 - date, []),
              )
            rest
          } else {
            expect tx.mint == assets.from_asset(r.marker, badge, -1)
            after_fee
          }
          roster(r, date, seats, pay_support(r, sponsors, guests, False)) == r.capacity
        }
      }
      Back(entry) -> {
        expect Event { rules: r, open, sponsors } = d
        expect open == 3 && own.output.value == event_value(r, open, sponsors)
        expect list.length(locked(tx)) == 1 && assets.is_zero(tx.mint)
        expect
          interval.is_entirely_before(tx.validity_range, r.closes) && signed(
            tx,
            entry.recipient,
          )
        expect
          !protocol_settings.read(tx, settings_policy, settings_name).pause_protocol
        expect
          entry.amount >= 5_000_000 && entry.amount <= 10_000_000_000 && list.length(
            sponsors,
          ) < 10
        let entries = [entry, ..sponsors]
        expect [o, ..] = tx.outputs
        next(
          o,
          addr,
          Event { rules: r, open, sponsors: entries },
          event_value(r, open, entries),
        )
      }
      Close -> {
        expect Event { rules: r, open, sponsors } = d
        expect
          own.output.value == event_value(r, open, sponsors) && tx.mint == assets.from_asset(
            r.marker,
            badge,
            -1,
          )
        expect
          interval.is_entirely_after(tx.validity_range, r.closes - 1) && list.length(
            locked(tx),
          ) == 1
        expect [host, ..outs] = tx.outputs
        expect pays(host, r.host, assets.from_lovelace(reserves(open)))
        // Force all refunds before allowing the marker to burn.
        let remaining = pay_support(r, sponsors, outs, True)
        list.length(remaining) == list.length(outs) - list.length(sponsors)
      }
      Recover -> {
        expect Seat { recipient, .. } = d
        expect signed(tx, recipient) && assets.is_zero(tx.mint)
        let inputs = locked(tx)
        expect [first, ..] = inputs
        if first.output_reference != own_ref {
          let recover: Data = Recover
          first.output.address == addr && pairs.get_first(
            tx.redeemers,
            Spend(first.output_reference),
          ) == Some(recover)
        } else {
          let total = list.foldl(
            inputs,
            assets.zero,
            fn(i, sum) {
              expect i.output.address == addr
              expect Seat { closes, recipient: a, .. } = state(i)
              expect
                a == recipient && interval.is_entirely_after(
                  tx.validity_range,
                  closes - 1,
                )
              assets.merge(sum, i.output.value)
            },
          )
          expect [out, ..] = tx.outputs
          pays(out, recipient, total)
        }
      }
      Collect -> {
        expect
          d == FeeBalance && list.length(locked(tx)) == 1 && assets.is_zero(
            tx.mint,
          )
        expect [o, ..] = tx.outputs
        list.has(tx.extra_signatories, treasury) && next(
          o,
          addr,
          FeeBalance,
          assets.from_lovelace(carrier),
        )
      }
    }
  }

  else(_) {
    fail
  }
}
