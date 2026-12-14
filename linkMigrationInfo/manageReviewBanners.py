import argparse
import re
from pathlib import Path


OLD_FEEDBACK_URL = "https://learncheme.com/www.learncheme.com/contact-us"
NEW_FEEDBACK_URL = "https://www.learncheme.com/contact-us"
BANNER_PATTERN = re.compile(
    r"<!-- BEGIN: Under Review Warning Component\b.*?"
    r"<!-- END: Under Review Warning Component -->",
    re.DOTALL,
)


def find_banner_files(demos_dir):
    return [
        path
        for path in sorted(demos_dir.rglob("index.html"))
        if BANNER_PATTERN.search(read_text(path))
    ]


def read_text(path):
    with path.open(encoding="utf-8", newline="") as file:
        return file.read()


def update_file(path, dry_run=False):
    text = read_text(path)
    replacements = 0

    def update_banner(match):
        nonlocal replacements
        banner = match.group(0)
        updated_banner = banner.replace(OLD_FEEDBACK_URL, NEW_FEEDBACK_URL)
        if updated_banner != banner:
            replacements += 1
        return updated_banner

    updated_text = BANNER_PATTERN.sub(update_banner, text)
    if replacements and not dry_run:
        with path.open("w", encoding="utf-8", newline="") as file:
            file.write(updated_text)
    return replacements


def main():
    parser = argparse.ArgumentParser(
        description="List demo review banners or fix their feedback links."
    )
    parser.add_argument(
        "--list",
        action="store_true",
        help="list pages containing a marked review banner without changing files",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="show pages that would be updated without changing files",
    )
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parents[1]
    demos_dir = repo_root / "demos"
    if not demos_dir.is_dir():
        parser.error(f"demos directory not found: {demos_dir}")

    banner_files = find_banner_files(demos_dir)
    if args.list:
        for path in banner_files:
            print(path.relative_to(repo_root))
        print(f"Found {len(banner_files)} page(s) with review banners.")
        return

    changed_files = 0
    for path in banner_files:
        if update_file(path, dry_run=args.dry_run):
            changed_files += 1
            action = "Would update" if args.dry_run else "Updated"
            print(f"{action}: {path.relative_to(repo_root)}")

    if changed_files:
        action = "would be updated" if args.dry_run else "updated"
        print(f"{changed_files} page(s) {action}.")
    else:
        print("No review banner feedback links need updating.")


if __name__ == "__main__":
    main()
