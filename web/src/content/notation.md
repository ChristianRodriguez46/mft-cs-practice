# Notation and conventions

How the test writes code and math, and the conventions the practice bank follows.

## Pseudocode style used on the test

The test uses no real programming language, only simple pseudocode. The official examples show:

- Assignment with `←`; comparison with `==`; relations `<`, `≤`, `≥`, `≠`.
- Typed declarations: `int i ← 0`, `int[] A`, `string name`.
- Classes: `class StudentInfo … end class StudentInfo`, objects with `new StudentInfo()`, fields with `x.name`.
- Parameters marked `pass-by-reference int x`; others are passed by value.
- `if ( cond ) … end if`, `while ( cond ) … end while`, procedures and functions closed with `end name`, `return value`.
- `print ( x )`; comments with `//`.
- Arrays indexed from 0 unless stated; preconditions written above an algorithm.

Practice-bank conventions (used in Practice Sets 1 and 2, compatible with the official style):

| Notation | Meaning |
|---|---|
| `x ← 5` | Assignment; `==` compares; `≠`, `≤`, `≥` as usual |
| `and`, `or`, `not` | Logical operators; `and` / `or` short-circuit |
| `a div b`, `a mod b` | Integer quotient and remainder of non-negative numbers; same rank as `*` and `/` |
| `for i ← a to b` | Runs i = a, a+1, …, b (both ends included); `downto` counts down |
| `A[0..n-1]`, `length(A)` | 0-based arrays and strings |
| `pass-by-reference int x` or `ref x` | Parameter is another name for the caller's variable |
| `procedure P ( … ) … end P`, `function f ( … ) … end f` | A function returns a value with `return`; `for each x in S` visits every element; `null` refers to no object |
| `class C … end class` | A variable of class type refers to an object; assigning or passing it copies the reference |
| `print ( a, b )` | Prints values separated by spaces; later prints continue on the same line |

## Notation and definitions

- Floor ⌊x⌋ and ceiling ⌈x⌉; O, Ω, Θ (g = O(f) when g(n) ≤ C·f(n) for all n past some N; Ω the reverse; Θ both).
- Logic: ∃, ∀, →, ¬, ∨, ∧, ⊕ (exclusive or). Sets: ∪, ∩, −, ⊆, ⊂, |A|.
- Strings and languages: ε is the empty string; x + y is union; xy concatenation; S* zero or more; S⁺ one or more; grammar productions α → β.
- Automata diagrams: states are circles, accepting states have double circles, the start state is marked "Start".

