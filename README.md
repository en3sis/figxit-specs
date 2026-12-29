# Figxit specs

The commands, options and values that [Figxit](https://github.com/en3sis/figxit) lists for each tool.

Each folder in `tools/` has four files:

| File | Who writes it | What it holds |
|---|---|---|
| `generated.json` | the daily job | what the tool lists, and the version it came from |
| `edits.json` | people | live values, dangerous commands, better descriptions |
| `source.json` | people | where to find new versions and how to read the tool |
| `tests.json` | people | lines to type and the rows they must show |

A tool without `checked` in `generated.json` was converted from Fig's collection, which stopped in May 2025, and hasn't been read since.

## Change a tool

Edit `edits.json`, add a line to `tests.json`, and run:

```sh
figxit specs test gh
figxit specs audit gh
```

`audit` finds names listed twice, broken names and texts, and commands with nothing in them.

If the tool doesn't list something, put it under `add`. If it lists something wrong, put the right text under `edit`. The next reading keeps both.

## Add a tool

```sh
figxit specs new <tool>
```

It takes the tool's package from Homebrew and writes the four files. Name the package if it differs: `--brew ripgrep` or `--npm typescript`.

## A command that differs between macOS and Linux

It has two folders, such as `ls` and `ls-linux`, with the same `name` in `generated.json`. `os` in `source.json` says which system each is for. macOS commands are read from their manual page (`"read": "man"`), which only works on a Mac:

```sh
figxit specs update ls
```

## Remove a tool

Delete its folder.

## Read a tool again

```sh
figxit specs update gh
```

`new` and `update` need Docker. The tool is downloaded in one container and run in another, which has no network. Neither has special rights or sees your files. If Docker isn't running, they stop.

A command under `values` runs on the user's machine while they type. It must only read, and it can start only the tool itself, `cargo`, `docker`, `git`, `npm`, `rustc` or `rustup`.

## Releases

Merging to `main` doesn't release. Every night, one release goes out with the changes since the last one, if a tool changed. To release sooner, run the Release workflow by hand.

## License

MIT. `NOTICE.md` says where the texts come from.
