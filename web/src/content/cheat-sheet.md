# MFT cheat sheet

Rules behind every content area of the Major Field Test in Computer Science, merged from the cheat sheets at the back of Practice Sets 1 and 2. Part A is code tracing (Set 1); Part B covers all seven content areas (Set 2).

## Part A: Code tracing

### How to trace any code question

| Rule | Details |
|---|---|
| 1. Read the question first | Know what you are hunting for: a printed line, a return value, or one variable at the end. |
| 2. Make a trace table | One column per variable, one row per loop pass or call. Write values down; do not keep them in your head. |
| 3. Check the boundaries | First pass, last pass, and the pass where the loop stops. Many wrong choices are off by one here. |
| 4. Match the language | The same expression can give different results in Python, Java, C and JavaScript (division, `==`, references). |
| 5. Use the choices | If your result is not a choice, re-check the rule the question is testing instead of guessing. |

### Loop bounds

| Rule | Details |
|---|---|
| `for i ← 1 to n` | Pseudocode: i = 1 … n, both ends included (n passes). |
| `range(a, b)` | Python: a … b−1. `range(a, b, -1)` counts down and stops before b. |
| `for (i = 0; i < n; i++)` | C, C++, Java, JS: i = 0 … n−1 (n passes). With `<=` it runs n+1 passes. |
| Nested loops | Total passes = sum of the inner count for each outer value. If the inner bound depends on i, add them up row by row. |
| `break` / `continue` | `break` leaves the innermost loop. `continue` skips to the next pass (in a `for`, the update still runs). |

### Integer division and remainder

| Rule | Details |
|---|---|
| Python `//`, `%` | Floor division: `-7 // 2 = -4`, `-7 % 2 = 1`. The remainder has the sign of the divisor. `7 / 2 = 3.5`. |
| C, C++, Java `/`, `%` | Truncate toward zero: `-7 / 2 = -3`, `-7 % 2 = -1`. The remainder has the sign of the dividend. |
| JavaScript `/`, `%` | `/` is real division: `7 / 2 = 3.5`. `Math.floor(-3.5) = -4`, `Math.trunc(-3.5) = -3`, `-7 % 2 = -1`. |
| Mixed types (Java, C) | int op int stays int. `5 / 2 * 2.0`: `5 / 2` is 2 first, then `2 * 2.0 = 4.0`. |
| Check | a = (a / b) * b + (a % b) holds in Python (with `//`), C, C++ and Java. In JavaScript use `Math.trunc(a / b)` for the quotient. |

### Operators

| Rule | Details |
|---|---|
| Precedence, high to low | ( ) · `**` (Python) · unary `-` `!` `++` `--` · `*` `/` `%` `//` · `+` `-` · `<<` `>>` · `<` `<=` `>` `>=` · `==` `!=` · `&` · `^` · `\|` · `&&`/`and` · `\|\|`/`or` · `?:` · `=` `+=`. This is the C, Java and JavaScript order; in Python `&` `^` `\|` rank above comparisons. |
| Python `**` | Right-associative: `2 ** 3 ** 2 = 2 ** 9 = 512`. Binds tighter than a leading minus: `-2 ** 2 = -4`. |
| Short-circuit | `A && B`: B is skipped when A is false. `A \|\| B`: B is skipped when A is true. Side effects in B then never happen. |
| `i++` vs `++i` | `a = i++` copies the old i, then adds 1. `a = ++i` adds 1 first. Both leave i one bigger. |
| Bitwise | `6 & 3 = 2` · `6 \| 3 = 7` · `6 ^ 3 = 5` · `1 << 3 = 8` · `13 >> 1 = 6`. Work in binary: 6 = 110, 3 = 011. |
| Characters | `'a'` is 97, `'A'` is 65, `'0'` is 48. C `'a' + 2` is 99 (`'c'` if printed with `%c`). Java `char + int` is an int. |
| Java `int` overflow | Wraps around: `Integer.MAX_VALUE + 1 == Integer.MIN_VALUE` (2147483647 + 1 = −2147483648). In C it is undefined behavior. |
| `switch` | Without `break`, execution falls through into the next cases until a `break` or the end. |

### Parameter passing

| Rule | Details |
|---|---|
| Pseudocode | By value unless marked `ref`. A `ref` parameter is another name for the caller's variable. |
| C | Always by value. To change the caller's variable, pass its address: `swap(&a, &b)` with `int *x` parameters. |
| C++ | By value (a copy) unless the parameter is a reference `int &x`, which changes the caller's variable. |
| Java | Always by value. For objects the value is a reference: changing a field is seen by the caller; reassigning the parameter is not. |
| Python | The parameter names the same object. `lst.append(x)` changes the caller's list; `lst = lst + [x]` makes a new list the caller never sees. |
| JavaScript | Same as Java: primitives are copied; objects and arrays are shared through the reference. |

### Recursion

| Rule | Details |
|---|---|
| Unwind, then rebuild | Write the calls going down until the base case, then substitute the return values going back up. |
| Print position | Print before the recursive call: prints on the way down (n, n−1, …). After the call: prints on the way back up (…, n−1, n). |
| Counting calls | Naive Fibonacci: calls(n) = calls(n−1) + calls(n−2) + 1, with calls(0) = calls(1) = 1. fib(5) makes 15 calls. |
| Static / default state | A C `static` local and a Python mutable default argument keep their value between calls. |

### Scope and closures

| Rule | Details |
|---|---|
| Shadowing | A local variable with the same name hides the global one inside that function only. |
| Python `global` | Without `global x`, assigning to x inside a function creates a new local x. |
| JS `var` vs `let` in a loop | `var`: one shared variable, so functions made in the loop all see its final value. `let`: a new variable per pass. |

### Arrays and strings

| Rule | Details |
|---|---|
| Python slices | `s[a:b]` takes a … b−1. `s[-1]` is the last item. `s[::-1]` reverses. `s[a:b:k]` takes every k-th item. |
| Java strings | `s.substring(b, e)` takes b … e−1. `s.charAt(i)` is 0-based. `s.length()` is the size. |
| 2D arrays | `A[r][c]`: r is the row. Row-major order walks each row left to right, top row first. |
| In-place reverse | Swap `A[i]` and `A[j]` while `i < j`, then `i++`, `j--`. Swapping all the way to the end undoes the reverse. |

### Data structures

| Rule | Details |
|---|---|
| Stack (LIFO) | push adds on top; pop removes the newest item. Used by DFS and by recursion. |
| Queue (FIFO) | enqueue adds at the back; dequeue removes the oldest item. Used by BFS. |
| Linked list | Follow `next` until null. To reverse: keep prev, curr, next; point `curr.next` at prev; move all three forward. |
| BST insert | Smaller goes left, larger goes right, starting from the root each time. Insertion order decides the shape. |
| Tree traversals | Preorder: node, left, right. Inorder: left, node, right (sorted for a BST). Postorder: left, right, node. Level order: row by row. |
| BFS / DFS | BFS visits by distance using a queue. DFS goes deep first using a stack or recursion. Mark a vertex visited so it is never visited twice. |
| Binary search | mid = (lo + hi) div 2. Too small: lo = mid + 1. Too big: hi = mid − 1. About log_2 n comparisons. |
| Hashing, linear probing | Slot = key mod m. If taken, try the next slot (wrap around to 0) until an empty one is found. |

### Sorting after k passes

| Rule | Details |
|---|---|
| Bubble sort | After pass k, the k largest values are in their final places at the end. |
| Selection sort | After pass k, the k smallest values are in their final places at the front (one swap per pass). |
| Insertion sort | After pass k, the first k+1 items are sorted among themselves (not necessarily final). |
| Big-O | Bubble, selection, insertion: O(n²) worst. Merge sort: O(n log n). Quicksort: O(n log n) average, O(n²) worst. Binary search: O(log n). |

### Objects

| Rule | Details |
|---|---|
| Overriding (Java) | Chosen at run time by the object's real class, even when called from a parent method. |
| Overloading (Java) | Chosen at compile time by the declared types of the arguments: `Object o = "hi"` picks `print(Object)`. |
| Static methods, fields | Static methods are hidden, not overridden: the declared type decides. A static field is shared by every instance. |
| Constructors | The parent constructor runs first, then the child's. C++ destructors run in reverse order: child, then parent. |
| C++ `virtual` | Through a base pointer or reference, only `virtual` methods use the real object's version. Passing a derived object by value slices it to the base. |
| Java `==` vs `.equals` | `==` compares references (same object?). `.equals` compares contents. Two `new String("a")` are `.equals` but not `==`. |
| Exceptions | The first matching `catch` runs (a subclass matches its parent's catch). `finally` always runs, even after `return`. |

### Python and JavaScript surprises

| Rule | Details |
|---|---|
| Python aliasing | `b = a` names the same list. `[[0] * 3] * 3` repeats one row three times; changing one row changes all. |
| Python `is` vs `==` | `==` compares values; `is` asks whether it is the same object. Two equal lists are `==` but not `is`. |
| Python attributes | Assigning `obj.x` creates an instance attribute that hides the class attribute for that object only. |
| Python `try` | Order: try, then except (if raised) or else (if not), then finally always. |
| JS `==` vs `===` | `==` converts types first: `0 == "0"`, `"" == 0` and `null == undefined` are true, but `null == 0` is false. `===` never converts. |
| JS oddities | `typeof null` is "object". Default `sort()` compares as strings: `[10, 9, 1].sort()` gives `[1, 10, 9]`. |

## Part B: All content areas

### Test-taking moves

| Rule | Details |
|---|---|
| I / II / III questions | Decide each statement on its own, true or false, before reading the choices. Then match the combination. |
| EXCEPT / NOT questions | Four choices are true. Mark each choice T or F; the single F is the answer. |
| Computed questions | Write the data down as a small table (time line, cache lines, frames, DP table) and fill it in row by row. |
| Grouped questions | Read the shared exhibit once, carefully. Each question in the group usually tests a different idea. |
| Pace | About 1:49 per question. If one takes over 3 minutes, mark a guess, flag it, and come back. |

### Discrete structures

| Rule | Details |
|---|---|
| Functions between finite sets | \|A\| = m, \|B\| = n: n^(m) functions; injective needs m ≤ n (n!/(n−m)! of them); bijective needs m = n. |
| Relations | Reflexive: a R a for all a. Symmetric: a R b ⇒ b R a. Antisymmetric: a R b and b R a ⇒ a = b. Transitive: a R b, b R c ⇒ a R c. Equivalence = reflexive + symmetric + transitive. |
| Sets | \|P(A)\| = 2^(\|A\|). \|A ∪ B\| = \|A\| + \|B\| − \|A ∩ B\|. De Morgan: complement of A ∪ B = Ā ∩ B̄. |
| Logic | p → q ≡ ¬p ∨ q ≡ ¬q → ¬p (contrapositive). The converse q → p and inverse ¬p → ¬q are NOT equivalent to p → q. n variables give 2^(n) truth-table rows. |
| Proofs | Induction: prove the base case, then assume P(k) and prove P(k+1). Contradiction: assume the negation and derive something false. |
| Counting | Ordered, no repeats: P(n, k) = n!/(n−k)!. Unordered: C(n, k) = n!/(k!(n−k)!). Repeats allowed, ordered: n^(k). Pigeonhole: n+1 items in n boxes put 2 in one box. |
| Number theory | gcd(a, b) = gcd(b, a mod b). Fermat: a^(p−1) ≡ 1 (mod p) for prime p not dividing a. An inverse of a mod m exists only when gcd(a, m) = 1. |
| Graphs and trees | Sum of degrees = 2 × edges. A tree with n vertices has n − 1 edges. Euler circuit: connected, every degree even; Euler path: exactly 0 or 2 odd vertices. Bipartite ⇔ no odd cycle ⇔ 2-colorable. |
| Probability | P(A \| B) = P(A ∩ B) / P(B). Independent: P(A ∩ B) = P(A)P(B). E[X + Y] = E[X] + E[Y] always. |

### Programming languages

| Rule | Details |
|---|---|
| Static vs dynamic scoping | Static (lexical): a free variable refers to where the function is written. Dynamic: to the most recent caller's binding at run time. |
| Typing | Static: types checked at compile time. Dynamic: checked at run time. Strong vs weak: whether implicit conversions between unrelated types are allowed. |
| Compiler phases | Lexical analysis (tokens) → syntax analysis (parse tree, grammar errors) → semantic analysis (types, declarations) → intermediate code → optimization → code generation. |
| Grammars | A grammar is ambiguous if some string has two different parse trees (or two leftmost derivations). Precedence is built in by putting lower-precedence operators higher in the grammar. |
| Memory | Locals and call frames: stack. Objects from `new`/`malloc`: heap. Globals and statics: static area. Reference counting cannot free cycles; tracing GC can. |
| Paradigms | Imperative (state + statements), object-oriented (objects + messages), functional (pure functions, no mutation, map/filter/reduce), logic (facts + rules). |
| Event-driven | The program registers handlers; an event loop calls each handler when its event fires, one at a time. |
| Exceptions | An uncaught exception unwinds the call stack until a matching handler is found; `finally` blocks run on the way out. |

### Algorithms and complexity

| Rule | Details |
|---|---|
| Loop counting | Nested independent loops multiply. A loop that halves (or doubles) its variable runs about log_2 n times. |
| Master theorem | T(n) = aT(n/b) + f(n). Let c = log_b a and compare f(n) with n^c: f smaller → Θ(n^c); same → Θ(n^c log n); f larger (and regular) → Θ(f(n)). |
| Sorting facts | Stable: insertion, merge, bubble. Not stable: selection, quick, heap. Comparison sorts need Ω(n log n) in the worst case. |
| Heaps | Insert: add at the end, sift up. Delete-min: move the last item to the root, sift down. Children of index i (0-based): 2i+1, 2i+2. |
| Graph algorithms | Dijkstra: no negative edges; settle the closest unsettled vertex. Kruskal: add cheapest edges that make no cycle. Prim: grow one tree by its cheapest outgoing edge. Topological order exists only for a DAG. |
| Strategies | Greedy: best local choice, needs a proof it is safe. Dynamic programming: overlapping subproblems, fill a table. Divide and conquer: split, solve, combine. |
| Amortized cost | Doubling a full array makes n appends cost O(n) in total, so O(1) each on average. |
| Complexity classes | P ⊆ NP. NP-complete: in NP and every NP problem reduces to it. To show X is NP-hard, reduce a known NP-complete problem TO X. The halting problem is undecidable. |
| Automata | Regular languages = DFA = NFA = regular expressions. They cannot count unboundedly (e.g. a^(n)b^(n) is not regular; it is context-free). |

### Systems: architecture

| Rule | Details |
|---|---|
| Two's complement | n bits hold −2^(n−1) … 2^(n−1) − 1. Negate: invert bits, add 1. Overflow when adding two same-sign numbers gives the opposite sign. |
| IEEE 754 single | 1 sign bit, 8 exponent bits (bias 127), 23 fraction bits. Value = (−1)^(s) × 1.fraction × 2^(exponent − 127). |
| Cache address split | offset bits = log_2(block size); index bits = log_2(number of lines or sets); tag = the rest. Direct-mapped: line = block number mod lines. |
| Pipelining | Ideal speedup ≈ number of stages. With stalls: CPI = 1 + stall cycles per instruction. Hazards: structural, data, control. |
| I/O | Polling: the CPU checks a device repeatedly. Interrupts: the device signals the CPU. DMA: the device moves data to memory without the CPU. Memory-mapped I/O uses ordinary load/store on reserved addresses; port-mapped I/O uses special I/O instructions and a separate address space. |

### Systems: operating systems

| Rule | Details |
|---|---|
| Scheduling | FCFS: arrival order. SJF: shortest burst next. Round robin: each process runs at most one quantum, then goes to the back of the ready queue. Turnaround = finish − arrival; waiting = turnaround − burst. |
| Page replacement | FIFO evicts the oldest page; LRU evicts the least recently used; optimal evicts the page used furthest in the future. FIFO can show Belady's anomaly. |
| Virtual addresses | offset bits = log_2(page size); page number bits = address bits − offset bits. |
| Deadlock | Needs all four: mutual exclusion, hold and wait, no preemption, circular wait. Break any one to prevent it. |
| Concurrency | `x = x + 1` is read, add, write: two threads can interleave and lose an update. A mutex or semaphore makes the critical section atomic. |

### Systems: networking

| Rule | Details |
|---|---|
| Layers (TCP/IP) | Application (HTTP, DNS, SMTP) · Transport (TCP, UDP) · Network (IP, routers) · Link (Ethernet, switches, ARP) · Physical. |
| TCP vs UDP | TCP: connection, reliable, ordered, flow and congestion control. UDP: connectionless, no delivery or order guarantee, lower overhead. |
| Subnets (CIDR) | /n leaves 32 − n host bits: 2^(32−n) addresses, 2^(32−n) − 2 usable hosts. Network address: host bits all 0; broadcast: host bits all 1. |
| Delays | Transmission = size ÷ bandwidth. Propagation = distance ÷ signal speed. Total for one packet on one link ≈ the sum (plus queueing). |

### Software engineering

| Rule | Details |
|---|---|
| Requirements | Functional: what the system does. Non-functional: qualities such as speed, security, usability, reliability. |
| Testing | Black-box: from the specification (equivalence classes, boundary values). White-box: from the code (statement, branch, path coverage). Branch coverage implies statement coverage. |
| Design quality | Aim for high cohesion (a module does one job) and low coupling (modules depend on each other little). |
| Patterns | Singleton: one instance. Observer: notify subscribers of changes. Factory: create objects without naming the class. Adapter: convert one interface to another. Strategy: swap algorithms at run time. Decorator: wrap an object to add behavior with the same interface. Facade: one simple interface over a complex subsystem. |
| Process models | Waterfall: phases in sequence. Iterative and agile: short cycles with working software and changing requirements. |

### Information management

| Rule | Details |
|---|---|
| SQL order | FROM → WHERE (filter rows) → GROUP BY → HAVING (filter groups) → SELECT → ORDER BY. COUNT(col), SUM, AVG, MIN and MAX skip NULLs; COUNT(*) counts rows. |
| Joins | Inner join keeps matching pairs only. A left join keeps every left row, with NULLs where there is no match. |
| Keys | Superkey: identifies rows. Candidate key: a minimal superkey. Primary key: the chosen candidate key. Foreign key: refers to a key in another table. |
| Normal forms | 1NF: atomic values. 2NF: no non-key attribute depends on part of a composite key. 3NF: no non-key attribute depends on another non-key attribute. BCNF: every determinant is a superkey. |
| Transactions (ACID) | Atomicity: all or nothing. Consistency: rules hold. Isolation: concurrent transactions do not see each other's partial work. Durability: committed data survives crashes. Anomalies under weak isolation: dirty read (reading uncommitted data), non-repeatable read (a re-read row changed), phantom (a re-run query returns new rows). |

### Other topics

| Rule | Details |
|---|---|
| Public-key cryptography | Encrypt with the receiver's public key; only their private key decrypts. Sign with the sender's private key; anyone verifies with the sender's public key. |
| Hashing vs encryption | A cryptographic hash is one-way and fixed-length (passwords are stored as salted hashes). Encryption is reversible with the key. |
| Web security | SQL injection: use parameterized queries. XSS: escape output in its context. HTTP is stateless; cookies or tokens carry session state. |
| Search in AI | A* finds an optimal path when its heuristic is admissible (never overestimates; graph search also needs it consistent). Minimax alternates max and min levels; alpha-beta pruning gives the same value with fewer nodes. |
| Graphics | In homogeneous coordinates a 2D point is (x, y, 1), so translation becomes a 3×3 matrix multiplication. Transformations apply right to left: M = T·R applies R first. |
| HCI | Fitts's law: time to hit a target grows with distance and shrinks with target size. Nielsen's heuristics include visibility of system status, consistency, error prevention. |
| Professional issues | Permissive licenses (MIT, BSD) allow reuse with attribution; copyleft (GPL) requires distributing derived works under the same license. |
