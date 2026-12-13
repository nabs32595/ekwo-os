-- Ekwo — the `contracts` module: a contract that is ended carries the day it
-- ended.
--
-- The readings of the module ask on which days a contract was in force —
-- `contracts.in_force_span()`, which the parties under contract
-- (`counts_by_month()`) and the recurring revenue (`recurring_revenue()`) both
-- read. A contract over (`expired`, `terminated`) is in force until its
-- `ends_on`. One that had no end — open-ended, it ran until it was
-- terminated — and was terminated without the day being written does not say
-- when it stopped, so it is in force in no month: the day a customer left,
-- every month it had been under contract lost it, and the history of a
-- steering screen changed backwards.
--
-- From now on, **ending a contract asks for the day it ended.** The trigger
-- that already refuses a state that goes back or a move out of a final state,
-- `contracts.complete_contract()`, refuses by name a contract written into a
-- state that is over with no `ends_on`, `contracts_end_date_needed`. It is
-- the one place every writer passes — `upsert_contract()`, `amend()`, the MCP
-- tools and the command line on top of them — so every surface gets the same
-- refusal. A contract that expires on its own date has one already:
-- `roll_forward()` expires only a contract whose `ends_on` is past.
--
-- **Only the act of ending is judged.** The refusal falls on a contract
-- created over, on one moved into a state that is over, and on one over whose
-- end is taken away. A contract ended without its day before this migration
-- is not rewritten and stays editable: its notes, its value, its attributes
-- change as before, and it is given its end whenever its user knows it — from
-- then on, the readings find it in force until that day. Until then they
-- still find it in force in no month, as `in_force_span()` says.
--
-- Additive: the function of the trigger is replaced, its trigger stays. No
-- table, no column, no row read or written.

create or replace function contracts.complete_contract()
returns trigger
language plpgsql
as $$
begin
  -- The company's currency where none is named: read, never a default.
  if new.currency_code is null then
    select c.currency_code into new.currency_code from public.companies c where c.id = new.company_id;
  end if;

  if new.renewal = 'tacit' and new.renews_on is null and new.ends_on is not null then
    new.renews_on := new.ends_on + 1;
  end if;

  if tg_op = 'UPDATE' and new.state is distinct from old.state then
    if contracts.state_rank(old.state) = 5 then
      raise exception 'contracts_closed: contract % is %, which is final', old.number, old.state
        using errcode = '23514';
    end if;
    if new.state = 'cancelled' and old.state = 'active' then
      raise exception 'contracts_bad_state: contract % is running; it is terminated, not cancelled', old.number
        using errcode = '23514';
    end if;
    if new.state in ('expired', 'terminated') and contracts.state_rank(old.state) < 3 then
      raise exception 'contracts_bad_state: contract % was never signed; it is cancelled, not %', old.number, new.state
        using errcode = '23514';
    end if;
    if contracts.state_rank(new.state) < contracts.state_rank(old.state) then
      raise exception 'contracts_state_backwards: contract % is %, and does not go back to %', old.number, old.state, new.state
        using errcode = '23514';
    end if;
  end if;

  -- Ended, a contract says the day it ended: created over, moved into a state
  -- that is over, or over and its end taken away. A row ended without one
  -- before this rule keeps its state and is edited as it stands.
  if new.state in ('expired', 'terminated') and new.ends_on is null
     and (tg_op = 'INSERT' or new.state is distinct from old.state or old.ends_on is not null) then
    raise exception 'contracts_end_date_needed: contract % is % without the day it ended; give its end date (ends_on), the last day it was in force, with the state', new.number, new.state
      using errcode = '23514';
  end if;

  if new.state in ('signed', 'active') and new.signed_on is null then
    new.signed_on := current_date;
  end if;
  return new;
end;
$$;

comment on function contracts.complete_contract() is
  'Before a contract is written: takes the company''s currency when none is named, sets renews_on to the day after ends_on for a tacit renewal that has none, writes signed_on on a contract that reaches signed without one, and refuses a state that goes back (contracts_state_backwards), a move out of a final state (contracts_closed), a running contract cancelled or an unsigned one terminated (contracts_bad_state), and a contract ended (expired, terminated) without the day it ended — created over, moved over, or its end taken away (contracts_end_date_needed). A contract ended without its day before that rule stays as it is and is edited as it stands.';
