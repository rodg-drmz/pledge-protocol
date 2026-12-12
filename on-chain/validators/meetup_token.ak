use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/interval
use aiken/primitive/bytearray
use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/assets.{AssetName, Assets, PolicyId}
use cardano/transaction.{InlineDatum, Output, OutputReference, Transaction}
use protocol_settings

const marker = "Meetup"

const reserve = 3_000_000

const refund_ada = 2_000_000

pub type Terms {
  policy: PolicyId,
  host: Address,
  price: Int,
  minimum: Int,
  goal: Int,
  capacity: Int,
  closes: Int,
  confirm_by: Int,
}

pub type Entry {
  recipient: Address,
  seats: Int,
  amount: Int,
}

pub type State {
  Running {
    terms: Terms,
    entries: List<Entry>,
    seats: Int,
    gross: Int,
    sponsors: Int,
  }
}

pub type Action {
  Join(Entry)
  Confirm
  Cancel
  ReturnAll
}

fn value(policy: PolicyId, name: AssetName, ada: Int, tokens: Int) -> Assets {
  assets.from_lovelace(ada) |> assets.add(policy, name, tokens)
}

fn signed(tx: Transaction, address: Address) -> Bool {
  expect VerificationKey(key) = address.payment_credential
  list.has(tx.extra_signatories, key)
}

// Consume a distinct output position for every contribution, including repeat addresses.
fn pay_entries(
  policy: PolicyId,
  name: AssetName,
  entries: List<Entry>,
  outputs: List<Output>,
  refund: Bool,
) -> Bool {
  when entries is {
    [] -> True
    [entry, ..rest] -> {
      expect [out, ..tail] = outputs
      out.address == entry.recipient && out.value == value(
        policy,
        name,
        refund_ada,
        if refund {
          entry.amount
        } else {
          0
        },
      ) && pay_entries(policy, name, rest, tail, refund)
    }
  }
}

validator meetup_token(
  settings_policy: PolicyId,
  settings_name: AssetName,
  treasury: VerificationKeyHash,
  policy: PolicyId,
  name: AssetName,
) {
  spend(
    datum: Option<State>,
    action: Action,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(Running { terms, entries, seats, gross, sponsors }) = datum
    expect Some(own) = transaction.find_input(tx.inputs, own_ref)
    expect
      list.all(
        tx.inputs,
        fn(i) {
          i.output_reference == own_ref || when
            i.output.address.payment_credential
          is {
            VerificationKey(_) -> True
            Script(_) -> False
          }
        },
      )
    expect !interval.is_empty(tx.validity_range)
    let state_value = value(
      policy,
      name,
      reserve + refund_ada * list.length(entries),
      gross,
    )
      |> assets.add(terms.policy, marker, 1)
    expect own.output.value == state_value
    let qualifies = if terms.minimum > 0 {
      seats >= terms.minimum
    } else {
      gross >= terms.goal
    }
    let burned = tx.mint == assets.from_asset(terms.policy, marker, -1)
    when action is {
      Join(entry) -> {
        expect
          assets.is_zero(tx.mint) && interval.is_entirely_before(
            tx.validity_range,
            terms.closes,
          ) && signed(tx, entry.recipient)
        expect
          when entry.recipient.stake_credential is {
            None -> True
            Some(Inline(VerificationKey(k))) -> bytearray.length(k) == 28
            Some(Inline(Script(k))) -> bytearray.length(k) == 28
            _ -> False
          }
        expect
          terms.capacity >= 1 && terms.capacity <= 30 && entry.seats >= 0 && seats + entry.seats <= terms.capacity
        let sponsored = entry.seats == 0
        expect
          if sponsored {
            sponsors < 10 && entry.amount >= 5_000_000 && entry.amount <= 10_000_000_000
          } else {
            entry.amount == entry.seats * terms.price && entry.amount >= 5_000_000
          }
        let next = Running {
          terms,
          entries: [entry, ..entries],
          seats: seats + entry.seats,
          gross: gross + entry.amount,
          sponsors: if sponsored {
            sponsors + 1
          } else {
            sponsors
          },
        }
        let next_value = assets.merge(
          state_value,
          value(policy, name, refund_ada, entry.amount),
        )
        list.any(
          tx.outputs,
          fn(o) {
            o.address == own.output.address && o.value == next_value && o.datum == InlineDatum(
              next,
            ) && o.reference_script == None
          },
        )
      }
      Confirm -> {
        expect burned && qualifies && signed(tx, terms.host)
        expect
          interval.is_entirely_after(tx.validity_range, terms.closes - 1) && interval.is_entirely_before(
            tx.validity_range,
            terms.confirm_by,
          )
        expect
          !protocol_settings.read(tx, settings_policy, settings_name).pause_protocol
        expect [host_out, ..others] = tx.outputs
        expect host_out.address == terms.host
        let fee = gross / 100
        expect fee > 0
        if terms.host.payment_credential == VerificationKey(treasury) {
          host_out.value == value(policy, name, reserve, gross) && pay_entries(
            policy,
            name,
            entries,
            others,
            False,
          )
        } else {
          expect [fee_out, ..guests] = others
          host_out.value == value(policy, name, reserve, gross - fee) && fee_out.address.payment_credential == VerificationKey(
            treasury,
          ) && fee_out.value == value(
            policy,
            name,
            assets.lovelace_of(fee_out.value),
            fee,
          ) && pay_entries(policy, name, entries, guests, False)
        }
      }
      _ -> {
        expect burned
        expect
          when action is {
            Cancel -> signed(tx, terms.host)
            ReturnAll ->
              interval.is_entirely_after(
                tx.validity_range,
                terms.confirm_by - 1,
              ) || !qualifies && interval.is_entirely_after(
                tx.validity_range,
                terms.closes - 1,
              )
            _ -> False
          }
        expect [host_out, ..guests] = tx.outputs
        host_out.address == terms.host && host_out.value == assets.from_lovelace(
          reserve,
        ) && pay_entries(policy, name, entries, guests, True)
      }
    }
  }

  else(_) {
    fail
  }
}
