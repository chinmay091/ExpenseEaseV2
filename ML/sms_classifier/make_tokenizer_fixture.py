"""Write backend/test/fixtures/hf_tokenizer_ids.json: Hugging Face token ids for sample texts.

The backend test checks that the JavaScript tokenizer (backend/src/utils/tokenizer.util.js)
produces the same ids the model saw during training.

Run from the repo root:  python ML/sms_classifier/make_tokenizer_fixture.py
"""
import json

from transformers import AutoTokenizer

TOKENIZER_DIR = "ML/sms_model_3class"  # tokenizer the deployed 3-class model was trained with
OUT = "backend/test/fixtures/hf_tokenizer_ids.json"
MAX_LENGTH = 128

TEXTS = [
    "Rs.1,500.00 debited from A/c XX7890; UPI Ref: 123456 \u20b9",
    "Rs.500.00 debited from A/c XX1234 on 12-01-26 to VPA swiggy@icici. UPI Ref 401234567890. Avl Bal Rs.10,250.00",
    "Your A/c XX5678 is credited with Rs.25,000.00 on 01-01-26 by NEFT from ACME PVT LTD.",
    "Sent Rs.120.00 from Kotak Bank AC X1234 to chai@ybl on 12-01-26. Not you, https://kotak.com/KBANKT/Fraud",
    "Your OTP for login is 482910. Valid for 5 mins. Do not share.",
    "INR 2500 credited to your account via NEFT",
    "VISA2096 10:07 Transfer 4472.33 INR from John Fleming Balance: 4506.19 INR",
    "A/c**1234 @ 5% p.a. #promo (T&C) [info] {x} ~y_z",
    "Caf\u00e9 cr\u00e8me \u2014 na\u00efve r\u00e9sum\u00e9",
    "\u0906\u092a\u0915\u0947 \u0916\u093e\u0924\u0947 \u0938\u0947 \u20b9500 \u0921\u0947\u092c\u093f\u091f \u0939\u0941\u090f",
    "Payment done \U0001F44D thanks",
    "\u4f60\u597d bank \u652f\u4ed8",
    "Tab\tand\nnewline   spaces\u00a0nbsp",
    "zero\u200bwidth",
    "supercalifragilisticexpialidociousxyzqwvbnm",
    "x" * 120,
    "",
    "debited " * 200,
]


def main():
    tok = AutoTokenizer.from_pretrained(TOKENIZER_DIR)
    rows = [{"text": t, "input_ids": tok(t, truncation=True, max_length=MAX_LENGTH)["input_ids"]} for t in TEXTS]
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, indent=1)
    print(f"wrote {len(rows)} cases to {OUT}")


if __name__ == "__main__":
    main()
