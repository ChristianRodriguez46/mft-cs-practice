# Verify harness

`npm run bank:verify` (or `node scripts/verify-bank/run.js [question-id ...]`) runs the verification programs in `data/verify/` and checks that each one prints the text of its question's correct option in `data/seed/question-bank.json`.

## Adding a verification program

1. Write the question in the seed first, so its id exists.
2. Create `data/verify/<question-id>.<ext>`:

   | Extension | Toolchain | Notes |
   |---|---|---|
   | `.py` | `python3 -I` | Also used for pseudocode questions: translate the pseudocode line by line. |
   | `.c` | `gcc -std=c17 -Wall -Wextra -Werror -fsanitize=address,undefined` | Wrap the shown snippet in a complete program. |
   | `.cpp` | `g++ -std=c++17 -Wall -Wextra -Werror -fsanitize=address,undefined` | Same flags as C. |
   | `.js` | `node` | |
   | `.java` | `javac` then `java Main` | Declare `public class Main`. |

3. Every line the student sees must appear in the program, in the same order. Add only what is needed to make it run (includes, `main`, a class wrapper).
4. The program prints exactly what the question asks about. The harness trims surrounding whitespace and trailing spaces on each line, then compares with the correct option's text.
5. If the option is written differently from the output (for example the option is `"12.0 ms"` and the program prints `12.0`), make the first line a comment `expect: <exact output>` (`# expect: 12.0` in Python, `// expect: 12.0` otherwise). The harness then compares with that text, and I check by hand that it matches the option.
6. Run `npm run bank:verify <question-id>` until it passes.

## Computed questions

A computed question (cache traces, page faults, Big-O step counts, subnets, probabilities, graph distances, SQL results) gets an independent check script that derives the answer from the same data the student sees: simulate, enumerate or compute. It must never print a constant or the option text. For SQL, build the table in SQLite (Python's `sqlite3` module works) and run the shown query.

## Results

- `PASS`: output matched.
- `FAIL`: wrong output, a compile error or warning, a non-zero exit, sanitizer output on stderr, a timeout (10 s), an unknown question id, or a pseudocode question verified with something other than `.py`. The command exits 1.
- `SKIP`: the toolchain is not installed (for example `toolchain missing: javac, java not found`). A skip is not a pass: run it on a machine that has the toolchain before the question ships.

## Rules for the programs

No randomness, time, user input, threads or set/hash ordering. C/C++: no undefined or implementation-defined behavior. The sanitizers catch most of it at run time.
