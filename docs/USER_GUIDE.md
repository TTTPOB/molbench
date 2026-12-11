# MolBench user guide

## Open a document

Start MolBench with `node scripts/dev.ts` and open the workbench at <http://127.0.0.1:18080>. Create or select a workspace, then open a MolBench project, a molecule document, or a supported sequence file such as GenBank or FASTA.

## View and edit

Select a molecule to inspect its sequence and annotations. Switch between sequence and map views as needed. Review previews before confirming changes, and use Undo or Redo to navigate history.

## Save your work

Save a project (`.mbproj`) or molecule (`.mbmol`) to keep MolBench state. Export to GenBank or FASTA to exchange sequences with other programs; those files are not full project backups. Reopen the native file to continue editing later.

## Use the command line

From the repository root, run `node apps/cli/bin/molbench.ts --help`. For an installed standalone CLI, run `molbench --help`. Use the CLI with a running MolBench instance from the same revision.
