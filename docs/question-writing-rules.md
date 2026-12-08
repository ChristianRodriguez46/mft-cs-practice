# Rules for writing and verifying MFT practice questions

I use these rules whenever I add questions to the bank, whether I write them by hand, with a chat, or with parallel writer agents. They are the rules that produced Practice Sets 1 and 2, updated for bank schema v2 (option pools and option references).

## Audience and level

I am writing for a computer science senior preparing for the ETS Major Field Test. Every question must be solvable by hand in about 2 minutes, without a computer or calculator, at real MFT difficulty: about 30% easy, 50% medium, 20% hard.

## What I want from the bank

- **Many question types, not only "what does this code print":** at most about a quarter of any area should be code output.
- **No repeats:** never copy or closely paraphrase the 16 ETS sample questions (change the scenario AND the numbers, not just the numbers), never reuse an idea already in the bank (check the `topic` fields first), and never test the same idea twice inside one group or set.
- **Original content only:** no textbook, website or famous examples (for example the classic 3/12/8 minimax leaves).
- **Easy to learn from:** every question carries a hint, a step-by-step explanation, a key idea and a trap.

## Kinds of question

| Kind | What it is | How I verify the answer |
|---|---|---|
| code-output | Code is shown; the answer is what it prints or returns | A program in `data/verify/` run by `npm run bank:verify` (see "The verify harness" below). Every shown line must appear in the program, in order. Pseudocode is checked through a faithful Python translation |
| computed | The answer is worked out from the stem, a table, a figure or code (Big-O counts, cache traces, page faults, subnets, SQL results, probabilities, graph distances) | An independent check script that derives the answer from the same data the student sees (simulate, enumerate, compute; never print a constant). SQL: build the table in SQLite and run the shown query |
| concept | Definitions and principles | A `basis` sentence citing the fact and a checkable source (textbook topic, RFC, standard), then an independent reviewer confirms that exactly one option is defensible |

## Styles to mix

| Style | Shape |
|---|---|
| result | What is printed / returned / the value of … |
| roman | Which of statements I, II, III is (are) true? Options like "I only", "I and II only", "I, II, and III" |
| best | Which is true / best / most appropriate / the reason |
| except | All of the following … EXCEPT (or "which is NOT"), with EXCEPT/NOT in capitals |
| fill | Which line has the bug / what fills the blank / which change makes it correct |
| chart | Read a chart, plot, diagram or table to reach a conclusion |

I also use **groups**: 2 or 3 consecutive questions sharing one exhibit (code fragment, table or figure). Each question in a group must test a different idea. The exhibit and the group intro are stored once, on the first member; later members have `intro: ""` and no code, tables or figures of their own.

## Options: a pool, not five fixed letters

Each question stores a **pool** of options, and every attempt draws from it, so the same question can look different from one test to the next.

- The pool holds **1 correct option and 3 to 6 wrong options**. Each option has a stable id (`o1`, `o2`, ...) that never changes once the question ships, because my history stores option ids. If I retire a wrong option I remove it; I never renumber the others.
- **Every wrong option comes from one specific, plausible mistake** (off-by-one, wrong division rule, value vs reference, wrong traversal order, ignoring WHERE, forgetting tail padding, ...). If I cannot name the mistake, the option does not go in.
- I write that mistake in the option's `why_wrong` field. It is optional but recommended: the review screen shows it next to the option. I write it so it reads on its own, for example "This choice counts up from 1 instead of down from 4."
- Options are distinct (ignoring case and spaces), in the same format and of similar length.
- `show` is how many options an attempt displays: 4 or 5. The pool must have at least `show` options.
- `order` says how the options are arranged:
  - `shuffle` (the default): pick `show - 1` wrong options from the pool, add the correct one, and shuffle.
  - `ascending`: pick the same way, then sort by value. I use it when every option is a plain number (integers, decimals, negatives, simple fractions like 3/8), as on the real test. "7.5 ms" or "1,000" is not a plain number, so those stay `shuffle`.
  - `fixed`: show the pool exactly as stored, with no sampling. I use it for roman-numeral questions and for any question whose options refer to other options or statements ("I and II only", "All of the above", "Neither ..."). A fixed pool must have exactly `show` options, and I spread the correct position evenly across A to E.

## Citing options: {{oN}}, never letters

Letters change from attempt to attempt, so I never cite an option by letter. In the stem, hint, explanation, key idea, trap and `why_wrong` I write the token `{{o3}}`, and the app renders it as "(C) <option text>" with the letter that option has in that attempt (or as the quoted text if the option was not shown).

- Because the token already prints the option text, I do not repeat it: "{{o3}} comes from counting up", not "{{o3}} 26 comes from counting up".
- "(C)", "Option C", "the answer is E" and "Answer: C" are all rejected by `npm run bank:validate`.
- Every token must name an option of the same question.

## Hints (my hint-fading plan)

- One short "ask yourself" question (at most 28 words, ending with "?") that points at step 1 of the explanation.
- It must never state the rule being tested, the key fact or the answer, and must not offer a two-way choice whose answer is the rule.
  - Bad: "Remember that TCP guarantees ordered delivery." / "Does it finish before or after the handler returns?"
  - Good: "For each property listed, what happens when a packet is lost in transit?"
- The app fades hints by round: Round 2 shows a hint only on request; Round 3 shows none during the test but shows the hint as an "ask yourself first" prompt in review; Round 4 (exam mode) shows none. A topic moves up a round after two correct answers in a row without a hint.

## Explanations

- 2 to 5 concrete steps, at most about 45 words each, with real values ("i = 3: x = 1 − 1 = 0"). Step 1 matches the hint; the last step names the answer with its token ("The answer is {{o4}}.").
- `key_idea`: the reusable rule in one sentence.
- `trap`: the most tempting wrong option, cited with its token, and the exact mistake that produces it ("{{o3}} comes from counting up instead of down"). I trace it to make sure the mistake really yields that option. The trap's option should also carry that mistake in its `why_wrong`.

## Exhibits

- Tables: at most 6 columns and 10 rows.
- Figures (graphs, trees, automata, game trees, plots of measured data): drawn in code (for example matplotlib), small (about 3.4 × 2.4 inches at most) so the figure, stem and options fit on one screen or page. Never draw the answer into the figure. Figure keys look like `figures/set3-q12-1.png` and the PNG goes into `data/seed/figures.json` as a data URI.
- Code: at most about 24 lines of 62 characters, 4-space indents, no tabs.

## The verify harness

`npm run bank:verify` runs every program in `data/verify/` and compares its trimmed output with the text of the question's correct option.

- Name the file `<question-id>.<ext>`: `.py`, `.c`, `.cpp`, `.js` or `.java` (a Java file declares `public class Main`). A pseudocode question gets a `.py` translation that follows the pseudocode line by line.
- If the option is formatted differently from what the program prints, the first line of the file is a comment `expect: <exact output>` (`#` in Python, `//` otherwise), and I check by hand that it matches the option.
- C and C++ are compiled with `-std=c17` / `-std=c++17 -Wall -Wextra -Werror -fsanitize=address,undefined`, so a warning, a leak or undefined behavior fails the check. If a toolchain is missing (for example `javac`), the file is reported as skipped, not passed.
- Computed questions get an independent check script that derives the answer from the data the student sees. It never prints a constant.

See `scripts/verify-bank/README.md` for the details.

## Determinism and safety for verification programs

No randomness, time, user input, threads or set/hash ordering in programs. C/C++: no undefined or implementation-defined behavior (no signed overflow, no `i = i++`, no uninitialized reads, no out-of-bounds access, no reliance on `sizeof(long)` or char signedness).

## Review before a question ships

1. `npm run bank:validate` passes and the verification program passes.
2. An independent reviewer (one who did not write the question) re-derives the answer by hand from what the student sees and checks the hint, steps, key idea, trap, every wrong option's mistake and the figure.
3. I fix every Critical (wrong or ambiguous answer) and Major (hint gives the answer away, wrong trap, misleading step, a wrong option with no real mistake behind it) finding before release.
4. `npm run bank:build` rebuilds `data/bank.sqlite`.
