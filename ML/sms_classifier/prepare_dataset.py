"""Turn an export of your own SMS inbox into an anonymized CSV ready for hand labeling.

Input (either):
  * the XML file written by the Android app "SMS Backup & Restore" (<sms address= date= body= type=>)
  * a CSV with the columns address, date, body (date in ms since epoch)

Output: ML/sms_classifier/data/real_sms_unlabeled.csv with the columns
  id, address, date, body, label, amount
`label` and `amount` are left blank for you to fill in:
  label  = NotTransaction | Debit | Credit   (Debit = money left your account, Credit = money came in)
  amount = the transaction amount in rupees, e.g. 1500.00 (blank for NotTransaction)
Label by reading each message. Do not copy the app's own output into the labels.

Anonymization (done before anything is written):
  * account / card / reference / phone numbers (runs of 6+ digits, and digits after XX, X or **)
    are replaced with other digits of the same length; the same number always maps to the same
    replacement, and amounts (digits right after Rs, INR or the rupee sign) are kept
  * the part of a UPI id or email before the @ is replaced (the bank handle after @ is kept)
  * links keep only their domain
  * "Dear <Name>" / "Hi <Name>" / "Hello <Name>" become "Dear Customer"
  * senders that are phone numbers are replaced the same way as other numbers
Names of people you paid or were paid by can still appear (e.g. "from RAHUL K"). The data
folder is gitignored; read the output before sharing it with anyone.

Usage (from the repo root):
  python ML/sms_classifier/prepare_dataset.py path/to/sms-export.xml
"""
import argparse
import csv
import hashlib
import hmac
import os
import re
import secrets
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))

CURRENCY_BEFORE = re.compile(r"(?:rs\.?|inr|₹)\s*$", re.IGNORECASE)
MASKED_NUMBER = re.compile(r"(?<![A-Za-z])((?:XX+|X|\*\*+))(\d{3,})", re.IGNORECASE)
LONG_NUMBER = re.compile(r"(?<![\d.,])\+?\d{6,}(?![\d,]*\.\d)")
HANDLE = re.compile(r"\b([A-Za-z0-9._-]+)@([A-Za-z][A-Za-z0-9.-]*)")
URL = re.compile(r"\b((?:https?://)?(?:www\.)?[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})(/[^\s]*)", re.IGNORECASE)
GREETING = re.compile(r"\b(Dear|Hi|Hello)\s+(?!customer\b|user\b|sir\b|madam\b)[A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?", re.IGNORECASE)


def load_salt(data_dir):
    """A random key kept next to the data, so the same number maps to the same replacement on every run."""
    os.makedirs(data_dir, exist_ok=True)
    salt_path = os.path.join(data_dir, ".salt")
    if not os.path.exists(salt_path):
        with open(salt_path, "w") as f:
            f.write(secrets.token_hex(32))
    with open(salt_path) as f:
        return f.read().strip().encode()


def make_anonymizer(salt):
    def digits_for(value):
        digest = hmac.new(salt, value.encode(), hashlib.sha256).hexdigest()
        return "".join(str(int(c, 16) % 10) for c in digest)

    def replace_digits(value):
        replacement = iter(digits_for(value) * 4)
        return "".join(next(replacement) if c.isdigit() else c for c in value)

    def long_number(match):
        if CURRENCY_BEFORE.search(match.string[max(0, match.start() - 6):match.start()]):
            return match.group(0)  # an amount, e.g. Rs.250000
        return replace_digits(match.group(0))

    def anonymize(text):
        text = URL.sub(lambda m: m.group(1) + "/x", text)
        text = HANDLE.sub(lambda m: "user" + digits_for(m.group(1))[:4] + "@" + m.group(2), text)
        text = MASKED_NUMBER.sub(lambda m: m.group(1) + replace_digits(m.group(2)), text)
        text = LONG_NUMBER.sub(long_number, text)
        text = GREETING.sub(lambda m: m.group(1) + " Customer", text)
        return text

    def anonymize_sender(address):
        return replace_digits(address) if re.fullmatch(r"\+?\d[\d\s-]{5,}", address.strip()) else address

    return anonymize, anonymize_sender


def read_xml(path):
    for el in ET.parse(path).getroot().iter("sms"):
        if el.get("type", "1") != "1":  # 1 = received; skip sent messages and drafts
            continue
        yield el.get("address", ""), el.get("date", ""), el.get("body", "")


def read_csv(path):
    with open(path, encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            yield row.get("address", ""), row.get("date", ""), row.get("body", "")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("export", help="SMS Backup & Restore XML, or CSV with address,date,body")
    parser.add_argument("--data-dir", default=os.path.join(HERE, "data"))
    args = parser.parse_args()
    out_path = os.path.join(args.data_dir, "real_sms_unlabeled.csv")

    anonymize, anonymize_sender = make_anonymizer(load_salt(args.data_dir))
    reader = read_xml if args.export.lower().endswith(".xml") else read_csv

    seen, rows = set(), []
    for address, date, body in reader(args.export):
        if not body.strip() or (address, date, body) in seen:
            continue
        seen.add((address, date, body))
        rows.append((anonymize_sender(address), date, anonymize(body)))

    rows.sort(key=lambda r: int(r[1]) if str(r[1]).isdigit() else 0)
    if os.path.exists(out_path):
        raise SystemExit(f"{out_path} already exists; move it away first so labels are not overwritten")
    with open(out_path, "w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["id", "address", "date", "body", "label", "amount"])
        for i, (address, date, body) in enumerate(rows, 1):
            writer.writerow([i, address, date, body, "", ""])
    print(f"wrote {len(rows)} messages to {out_path}")


if __name__ == "__main__":
    main()
