# Repository internals / CodeWiki workflow

Use this workflow when the user wants an architectural explanation of a code
repository rather than a single diff.

## 0. Freeze the baseline

Record the repository URL, default branch, exact commit hash and date, latest
relevant release tag, license, primary languages, build system, and documented
runtime requirements. Check out or inspect that exact revision. If the project
has no useful release tag, label the baseline `<branch>-<YYYY-MM>` and include
the commit in the opening evidence block.

## 1. Map the repository

Start with cheap structural evidence:

- top-level tree and package boundaries;
- executable entry points and public APIs;
- build manifests and dependency files;
- central interfaces, registries, configuration, and state types;
- tests, examples, benchmarks, and documentation;
- generated, vendored, test-only, and deprecated directories to exclude.

Build a symbol and file search plan before reading large files linearly.

## 2. Derive modules from several signals

Do not treat directories as architecture automatically. Combine:

1. **Entry points and public APIs** — where requests, commands, or data enter.
2. **Dependency direction** — which packages call or own which abstractions.
3. **State ownership** — who creates, mutates, persists, and releases state.
4. **Runtime flow** — control, data, error, concurrency, and lifecycle paths.
5. **Tests and configuration** — stable boundaries revealed by fixtures,
   feature flags, and integration tests.

For each proposed module, identify its responsibility, entry symbols, owned
state, outgoing dependencies, extension points, and evidence files. Merge
modules that cannot be explained independently; split a “god module” when its
subsystems own different state or lifecycles.

### Optional graph analysis

If `graphify` is already available and the codebase benefits from a dependency
graph, it may supplement manual inspection:

```bash
graphify <package-dir> --code-only
graphify cluster-only <package-dir> --no-label
```

Community output is heuristic and its module names require source inspection.
Never use a generated cluster as evidence without checking the underlying
files and edges.

## 3. Read each module deeply

For every module, trace at least one representative end-to-end path:

- caller and entry function;
- input validation and normalization;
- core transformations and state changes;
- external calls, scheduling, or device work;
- outputs, errors, cleanup, and retry behavior;
- the test that best demonstrates the contract.

Analyze modules sequentially by default. Delegate or parallelize module reads
only when the user explicitly asks for multi-agent work and the active session
allows it. Regardless of execution mode, reconcile terminology, call order,
and shared state against the same baseline commit.

## 4. Reconstruct system-wide flows

Module summaries are not enough. Trace the paths readers need to understand:

- startup and configuration;
- main request/command lifecycle;
- core data flow and representation changes;
- concurrency, queues, locks, async boundaries, or device streams;
- persistence, caching, and invalidation;
- failure propagation and recovery;
- shutdown and resource cleanup;
- plugin or extension registration.

Verify each arrow in a diagram against a real call, event, data dependency, or
ownership relationship. Label asynchronous or conditional edges explicitly.

## 5. Choose one article or a series

Use one article when the architecture and one representative runtime flow fit
coherently. Use a series when modules require independent deep explanations.

For a series, prefer:

```text
src/content/articles/<category-path>/<series-slug>/
  00-overview.md
  01-<module>.md
  02-<module>.md
```

These routes become `/articles/<category-path>/<series-slug>/00-overview`, etc.
The category path must match each file's frontmatter. Every file needs valid
frontmatter and must stand alone in search results.

Use [codewiki-template.md](codewiki-template.md) for the article shapes.

## 6. Create diagrams

An overview normally benefits from:

- one architecture/ownership diagram;
- one main runtime or data-flow diagram;
- a state or concurrency diagram only when it materially clarifies behavior.

Read [svg-design.md](svg-design.md) before creating SVG. Store diagrams under
the `<series-or-article-slug>/` directory beside the Markdown file and reference `./<series-or-article-slug>/...`.

## 7. Accuracy audit

Before publishing:

1. Recheck all paths, symbols, defaults, and version claims at the baseline.
2. Confirm every diagram edge and module boundary from source.
3. Check that generated or deprecated code is not presented as the primary
   runtime path.
4. Separate documented guarantees, observed implementation, and inference.
5. Verify internal links and every image path.
6. Run the focused validator for each article, then `npm run build`.

Do not claim completeness when language-specific analysis omitted a runtime,
generated layer, native extension, or deployment component. State the boundary
of the analysis instead.
