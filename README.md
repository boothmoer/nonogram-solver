# Nonogram solver

A nonogram (paint-by-numbers) solver for make.fun's
`nonogram-solver-01-run-20261202` ($150, 50 places). One program, `main.ts`,
answers all 10 instances of a set in a single run.

## How it works

- **Exact line solving.** Each row and column is solved exactly with a
  forward/backward dynamic program over the clue blocks: for every cell it
  decides whether it can be filled and/or empty in some placement consistent
  with the clue and the cells already known. Cells forced one way by every
  placement are fixed.
- **Propagation.** Lines are re-solved whenever a cell they cross changes,
  until no line forces anything new (fixed point).
- **Contradiction probing.** Before the first branch, unknown cells are
  sampled across the grid and tried both ways; a value that contradicts the
  clues forces the cell the other way.
- **Lookahead branching.** The first branch is chosen by probing the unknown
  cells of the most constrained lines and picking the one whose best value
  forces the most cells. Deeper branches pick the unknown cell of the line
  with the fewest valid placements (counted exactly, capped).
- **Depth-first search** with the above propagation at every node.

The solver is deterministic: no clock reads, no randomness, no environment
reads. Work is bounded by fixed node budgets (never by wall time), so two
executions on the same set write identical bytes.

## Running

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` reads `/input/<id>/puzzle.txt` (or `$MAKEFUN_INPUT_DIR`) for the
instances it finds there and writes `/output/<id>/solution.txt` (or
`$MAKEFUN_OUTPUT_DIR`): one line per row, `#` filled, `.` empty, exactly the
puzzle's width per row. Instances are solved smallest first so the easy ones
are banked before the big ones spend the shared node budget.

## Practice set

On the kit's practice set the solver scores **500,000 / 1,000,000**
(5 of 10 instances solved) in well under the 60-second wall budget. The
four 60–70 puzzles and one 40–50 puzzle are the hard ones: plain line solving
leaves ~99% of their cells unknown, and they need far more search nodes than
the budget allows.

## License

MIT
