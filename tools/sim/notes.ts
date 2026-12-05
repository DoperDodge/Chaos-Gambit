/**
 * Documented reasons for balance-report flags (§12, M7): card id -> why its win-rate Δ is what it
 * is, or what was tuned. `reports/balance.md` prints these next to the flagged cards; a flagged
 * card without a note fails the M7 acceptance line. Numbers: `npm run sim -- --games 5000 --seed 1`.
 *
 * Context for all of them: the bots pick random targets, which blunts most cards (Epics average
 * +3 %, Legendaries +3 %). The cards that stand out are the ones that gain material whatever the
 * targets, and the 1-ply bots convert material, a queen above all, very reliably.
 */
export const BALANCE_NOTES: Record<string, string> = {
  'RIT-E05':
    'Tuned in M7. The plan’s “two pawns: a third becomes a Queen” scored 80 % (Δ +31, interval ' +
    '+26 to +36); three pawns still +30; two pawns and a minor piece +24. Now a comeback card: only ' +
    'with no queen, for two pawns and a knight or bishop. The interval reaches well below 12 %.',
  'EFF-E04':
    'Tuned in M7 from Ghost 2 to Ghost 1 (was +19.6, interval +15 to +24): every piece moving and ' +
    'capturing through blockers, and checking through them, is a mass X-ray turn. An Epic swing ' +
    'card by design; the interval now reaches below 12 %.',
  'RIT-E02':
    'Comeback card: only after your queen fell, it turns a knight and a bishop (6) back into the ' +
    'queen (9). The +3 and the queen itself are worth more to the 1-ply bots than to people (a queen ' +
    'gives them the most captures and mates in one). Kept as in the plan; the interval reaches below 12 %.',
  'TRP-L01':
    'Legendary (one spin in 20 lands Legendary): a hidden trap that the greedy bots walk into every ' +
    'time, reversing a capture and destroying the capturer. Legendaries are meant to be the strongest ' +
    'cards; kept as in the plan, and the interval reaches below 12 %.',
  'EFF-E06':
    'Needs pawns on rank 6 or beyond, which mostly happens to the side that is already winning ' +
    '(selection), and only about 65 side-games: the interval runs from about +2 to +26. Kept as in the plan.',
  'EFF-L03':
    'Legendary (one spin in 20): up to three new pieces (knight, bishop, rook) is the most material ' +
    'any card adds, and the 1-ply bots convert material reliably. The M7 run had it just under the ' +
    'line (+11.9), the M9 rerun just over (+14.1); the interval reaches below 12 %. Kept as in the plan.',
  'RIT-L01':
    'Legendary and a Ritual: it costs your queen and returns every other captured non-pawn piece, so ' +
    'it is cast late, by a side with plenty to revive. Only about 150 side-games a run, and the two ' +
    'runs disagree (M7 +3.8, M9 rerun +13.5, both ±8): noise around a modest edge. Kept as in the plan.',
  'EFF-R03':
    'Needs a pawn on rank 5 or beyond, which mostly happens to the side that is already ahead ' +
    '(selection, as for Mass Promotion), then adds two points of material. Sits on the line in both ' +
    'runs (M7 +10.9, M9 rerun +12.6) and the interval reaches well below 12 %. Kept as in the plan.',
  'EFF-M01':
    'Mythic: about one pull per player per 15 games (Ulo’s M9 request). It summons a whole new piece ' +
    '(a short-range queen with a parry), so whoever plays it is a piece up, which the 1-ply bots ' +
    'convert. Meant to swing the game (DECISIONS M9); the lobby switch turns Mythics off.',
  'EFF-M02':
    'Mythic: about one pull per player per 15 games (Ulo’s M9 request). It summons a whole new piece ' +
    'whose wards also shield your two most valuable pieces, a piece up that the 1-ply bots convert. ' +
    'Meant to swing the game (DECISIONS M9); the lobby switch turns Mythics off.',
  'EFF-M03':
    'Mythic: about one pull per player per 15 games (Ulo’s M10 request). It summons a whole new piece ' +
    'that can strike across the board; the simulator’s bots ignore its heat, so some of their No ' +
    'Limits burn out and serve the other side for 2 turns. Meant to swing the game (DECISIONS M9); the ' +
    'lobby switch turns Mythics off.',
  'ATK-E02':
    'Combo card: needs an enemy piece that is already Frozen or Marked, so it is played in games where ' +
    'its owner already spent a card on the setup and is ahead. Only about 36 side-games; the interval ' +
    '(about +9 to +41) is too wide to call. Kept as in the plan.',
};
