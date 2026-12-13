use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/interval
use aiken/primitive/bytearray
use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/assets.{AssetName, Assets, PolicyId}
use cardano/transaction.{InlineDatum, Output, OutputReference, Transaction}
use protocol_settings

const marker = "Giveaway"

const reserve = 4_000_000

const float = 2_000_000

pub type Rules {
  policy: PolicyId,
  host: Address,
  buyer: Address,
  reviewer: VerificationKeyHash,
  box_a: ByteArray,
  box_b: ByteArray,
  cap_a: Int,
  cap_b: Int,
  closes: Int,
  confirm_by: Int,
}

pub type Entry {
  recipient: Address,
  choice: Int,
  amount: Int,
}

pub type State {
  rules: Rules,
  entries: List<Entry>,
  receipt: ByteArray,
  price: Int,
}

pub type Action {
  Join(Entry)
  Claim(ByteArray, Int)
  Pay
  Cancel
  ReturnAll
}

fn gross(net: Int) -> Int {
  net + net / 99
}

fn total(entries: List<Entry>, choice: Int) -> Int {
  list.foldl(
    entries,
    0,
    fn(e, n) {
      if e.choice == choice {
        n + e.amount
      } else {
        n
      }
    },
  )
}

fn winner(a: Int, b: Int, either: Int, cap_a: Int, cap_b: Int) -> Int {
  let first = a + either >= gross(cap_a)
  let second = b + either >= gross(cap_b)
  if first && ( !second || a >= b ) {
    0
  } else if second {
    1
  } else {
    -1
  }
}

fn value(policy: PolicyId, name: AssetName, ada: Int, tokens: Int) -> Assets {
  assets.from_lovelace(ada) |> assets.add(policy, name, tokens)
}

fn signed(tx: Transaction, address: Address) -> Bool {
  expect VerificationKey(key) = address.payment_credential
  list.has(tx.extra_signatories, key)
}

fn refunds(
  entries: List<Entry>,
  outputs: List<Output>,
  policy: PolicyId,
  name: AssetName,
  selected: Int,
  dedicated: Int,
  flexible: Int,
) -> Bool {
  when entries is {
    [] -> dedicated == 0 && flexible == 0
    [e, ..rest] -> {
      expect [out, ..tail] = outputs
      let budget = if e.choice == selected {
        dedicated
      } else if e.choice == 2 {
        flexible
      } else {
        0
      }
      let used = if e.amount < budget {
        e.amount
      } else {
        budget
      }
      out.address == e.recipient && out.value == value(
        policy,
        name,
        float,
        e.amount - used,
      ) && refunds(
        rest,
        tail,
        policy,
        name,
        selected,
        if e.choice == selected {
          dedicated - used
        } else {
          dedicated
        },
        if e.choice == 2 {
          flexible - used
        } else {
          flexible
        },
      )
    }
  }
}

validator giveaway(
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
    expect Some(s) = datum
    let r = s.rules
    expect VerificationKey(buyer_key) = r.buyer.payment_credential
    expect
      buyer_key != r.reviewer && r.cap_a >= 1_000_000 && r.cap_b >= 1_000_000 && r.closes < r.confirm_by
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
    let a = total(s.entries, 0)
    let b = total(s.entries, 1)
    let either = total(s.entries, 2)
    let count = list.length(s.entries)
    let current = value(policy, name, reserve + float * count, a + b + either)
      |> assets.add(r.policy, marker, 1)
    expect own.output.value == current
    let selected = winner(a, b, either, r.cap_a, r.cap_b)
    let after_close = interval.is_entirely_after(
      tx.validity_range,
      r.closes - 1,
    )
    let in_window = after_close && interval.is_entirely_before(
      tx.validity_range,
      r.confirm_by,
    )
    let burned = tx.mint == assets.from_asset(r.policy, marker, -1)
    when action is {
      Join(e) -> {
        expect
          count < 32 && e.choice >= 0 && e.choice <= 2 && e.amount >= 1_000_000 && e.amount <= 10_000_000_000
        expect
          signed(tx, e.recipient) && when e.recipient.stake_credential is {
            None -> True
            Some(Inline(VerificationKey(k))) -> bytearray.length(k) == 28
            Some(Inline(Script(k))) -> bytearray.length(k) == 28
            _ -> False
          }
        expect
          interval.is_entirely_before(tx.validity_range, r.closes) && assets.is_zero(
            tx.mint,
          )
        expect
          !protocol_settings.read(tx, settings_policy, settings_name).pause_protocol
        let next = State { ..s, entries: [e, ..s.entries] }
        let amount = assets.merge(current, value(policy, name, float, e.amount))
        list.any(
          tx.outputs,
          fn(o) {
            o.address == own.output.address && o.value == amount && o.datum == InlineDatum(
              next,
            ) && o.reference_script == None
          },
        )
      }
      Claim(hash, net) -> {
        expect
          selected >= 0 && in_window && signed(tx, r.buyer) && assets.is_zero(
            tx.mint,
          )
        expect
          s.price == 0 && bytearray.length(hash) == 32 && net >= 1_000_000 && net <= if selected == 0 {
            r.cap_a
          } else {
            r.cap_b
          }
        let next = State { ..s, receipt: hash, price: net }
        list.any(
          tx.outputs,
          fn(o) {
            o.address == own.output.address && o.value == current && o.datum == InlineDatum(
              next,
            ) && o.reference_script == None
          },
        )
      }
      Pay -> {
        expect
          burned && selected >= 0 && in_window && s.price >= 1_000_000 && bytearray.length(
            s.receipt,
          ) == 32 && list.has(tx.extra_signatories, r.reviewer)
        expect
          !protocol_settings.read(tx, settings_policy, settings_name).pause_protocol
        expect [host, buyer, fee, ..tail] = tx.outputs
        let cost = gross(s.price)
        let backing = if selected == 0 {
          a
        } else {
          b
        }
        let used = if cost < backing {
          cost
        } else {
          backing
        }
        host.address == r.host && host.value == assets.from_lovelace(reserve) && buyer.address == r.buyer && buyer.value == value(
          policy,
          name,
          assets.lovelace_of(buyer.value),
          s.price,
        ) && fee.address.payment_credential == VerificationKey(treasury) && fee.value == value(
          policy,
          name,
          assets.lovelace_of(fee.value),
          cost - s.price,
        ) && refunds(
          list.reverse(s.entries),
          tail,
          policy,
          name,
          selected,
          used,
          cost - used,
        )
      }
      _ -> {
        expect burned
        expect
          when action is {
            Cancel -> signed(tx, r.host)
            ReturnAll ->
              interval.is_entirely_after(tx.validity_range, r.confirm_by - 1) || after_close && selected == -1
            _ -> False
          }
        expect [host, ..tail] = tx.outputs
        host.address == r.host && host.value == assets.from_lovelace(reserve) && refunds(
          list.reverse(s.entries),
          tail,
          policy,
          name,
          -1,
          0,
          0,
        )
      }
    }
  }

  else(_) {
    fail
  }
}

test flexible_backing_and_tie() {
  winner(30_000_000, 30_000_000, 80_000_000, 100_000_000, 100_000_000) == 0 && winner(
    30_000_000,
    31_000_000,
    80_000_000,
    100_000_000,
    100_000_000,
  ) == 1 && winner(0, 0, 500_000_000, 1_300_000_000, 1_300_000_000) == -1 && gross(
    1_300_000_000,
  ) - gross(1_300_000_000) / 100 == 1_300_000_000
}
