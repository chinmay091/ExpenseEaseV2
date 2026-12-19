"""Split the hand-labeled SMS into train and test sets, grouped by sender.

All messages from one sender go to the same side, so the test set measures how the model does
on banks and formats it has not seen, not on near-copies of training messages. The sender's
operator/circle prefix is ignored (AD-HDFCBK and VM-HDFCBK-S are the same sender).

Run this once, before changing any model or rule, and then leave test.csv alone: record its
sha256 (printed below) in BENCHMARKS.md and never train or tune on it.

Usage (from the repo root):
  python ML/sms_classifier/split_dataset.py
Reads  ML/sms_classifier/data/real_sms_labeled.csv  (real_sms_unlabeled.csv with labels filled in)
Writes ML/sms_classifier/data/train.csv and test.csv
"""
import argparse
import csv
import hashlib
import os
import random
import re
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
LABELS = ("NotTransaction", "Debit", "Credit")


def sender_group(address):
    match = re.fullmatch(r"[A-Z]{2}-([A-Z0-9]+)(?:-[A-Z])?", address.strip().upper())
    return match.group(1) if match else address.strip().upper()


def check(rows):
    problems = []
    for row in rows:
        if row["label"] not in LABELS:
            problems.append(f"id {row['id']}: label {row['label']!r} is not one of {LABELS}")
        elif row["label"] != "NotTransaction":
            try:
                if float(row["amount"]) <= 0:
                    raise ValueError
            except ValueError:
                problems.append(f"id {row['id']}: {row['label']} needs a positive amount, got {row['amount']!r}")
    if problems:
        raise SystemExit("Fix these rows first:\n  " + "\n  ".join(problems[:50]))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data-dir", default=os.path.join(HERE, "data"))
    parser.add_argument("--input", help="default: <data-dir>/real_sms_labeled.csv")
    parser.add_argument("--test-fraction", type=float, default=0.3)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    args.input = args.input or os.path.join(args.data_dir, "real_sms_labeled.csv")

    test_path = os.path.join(args.data_dir, "test.csv")
    if os.path.exists(test_path):
        raise SystemExit(f"{test_path} already exists. The test set is frozen; delete it only to start over.")

    with open(args.input, encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    check(rows)

    groups = defaultdict(list)
    for row in rows:
        groups[sender_group(row["address"])].append(row)
    names = sorted(groups)
    random.Random(args.seed).shuffle(names)

    test, train = [], []
    for name in names:
        (test if len(test) < args.test_fraction * len(rows) else train).extend(groups[name])

    fields = list(rows[0].keys())
    for path, part in ((os.path.join(args.data_dir, "train.csv"), train), (test_path, test)):
        with open(path, "w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=fields)
            writer.writeheader()
            writer.writerows(part)

    with open(test_path, "rb") as f:
        digest = hashlib.sha256(f.read()).hexdigest()
    for name, part in (("train", train), ("test", test)):
        counts = Counter(r["label"] for r in part)
        senders = len({sender_group(r["address"]) for r in part})
        print(f"{name}: {len(part)} messages from {senders} senders, " + ", ".join(f"{l} {counts[l]}" for l in LABELS))
    print(f"test.csv sha256: {digest}")
    small = [l for l in LABELS if Counter(r["label"] for r in test)[l] < 30]
    if small:
        print(f"warning: fewer than 30 test messages for {small}; metrics for them will be noisy")


if __name__ == "__main__":
    main()
