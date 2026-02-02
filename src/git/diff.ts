import { simpleGit } from "simple-git";

const git = simpleGit();

const DIFF_EXCLUDES = [":!package-lock.json", ":!yarn.lock"];

export async function getDiff() {
    try {
        return await git.diff(["HEAD", "--", ".", ...DIFF_EXCLUDES]);
    } catch (error) {
        if (
            error instanceof Error &&
            /ambiguous argument 'HEAD'/.test(error.message)
        ) {
            return await git.diff(["--", ".", ...DIFF_EXCLUDES]);
        }
        throw error;
    }
}

export async function getBranchName() {
    const branch = await git.branch();
    return branch.current;
}

export async function getBranchDiff(
    targetBranch: string,
    headBranch?: string,
    shouldFetch = false,
) {
    if (shouldFetch) {
        await git.fetch();
    }

    const currentBranch = headBranch || (await getBranchName());
    const diff = await git.diff([
        `${targetBranch}...${currentBranch}`,
        "--",
        ".",
        ...DIFF_EXCLUDES,
    ]);

    return { diff, currentBranch };
}

export async function getBranchDiffStat(
    targetBranch: string,
    headBranch?: string,
    shouldFetch = false,
) {
    if (shouldFetch) {
        await git.fetch();
    }

    const currentBranch = headBranch || (await getBranchName());
    const diff = await git.diff([
        "--stat",
        `${targetBranch}...${currentBranch}`,
        "--",
        ".",
        ...DIFF_EXCLUDES,
    ]);

    return { diff, currentBranch };
}
