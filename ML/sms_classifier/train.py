"""Fine-tune the 3-class SMS classifier (NotTransaction / Debit / Credit) on your labeled real SMS
and export it to ONNX for the backend.

Starts from the model trained on ML/converted_messages_3class.csv (ML/sms_model_3class, made by
ML/sms_training2.ipynb) and continues training on data/train.csv only. A part of train.csv,
again split by sender, picks the best epoch. data/test.csv is never read here.

Usage (from the repo root):
  python ML/sms_classifier/train.py
Then measure it, without changing anything else:
  node backend/scripts/eval_sms.mjs --model ML/sms_model_finetuned/sms_classifier.onnx
"""
import argparse
import os
import random
import sys

import numpy as np
import pandas as pd
import torch
from datasets import Dataset
from sklearn.metrics import f1_score
from transformers import AutoModelForSequenceClassification, AutoTokenizer, Trainer, TrainingArguments

HERE = os.path.dirname(os.path.abspath(__file__))
ML_DIR = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from split_dataset import sender_group  # noqa: E402

LABEL2ID = {"NotTransaction": 0, "Debit": 1, "Credit": 2}
ID2LABEL = {v: k for k, v in LABEL2ID.items()}
MAX_LENGTH = 128  # must match ML_CONFIG.MAX_LENGTH in backend/src/constants/smsPatterns.js


def split_by_sender(df, fraction, seed):
    groups = sorted(df["address"].map(sender_group).unique())
    random.Random(seed).shuffle(groups)
    held, count = set(), 0
    for g in groups:
        if count >= fraction * len(df):
            break
        held.add(g)
        count += (df["address"].map(sender_group) == g).sum()
    mask = df["address"].map(sender_group).isin(held)
    return df[~mask], df[mask]


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--train", default=os.path.join(HERE, "data", "train.csv"))
    parser.add_argument("--base-model", default=os.path.join(ML_DIR, "sms_model_3class"))
    parser.add_argument("--output", default=os.path.join(ML_DIR, "sms_model_finetuned"))
    parser.add_argument("--epochs", type=int, default=4)
    parser.add_argument("--lr", type=float, default=2e-5)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--max-steps", type=int, default=-1, help="for a quick smoke run only")
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    random.seed(args.seed)
    np.random.seed(args.seed)
    torch.manual_seed(args.seed)

    df = pd.read_csv(args.train, dtype=str, keep_default_na=False)
    df = df[df["label"].isin(LABEL2ID)]
    df["label"] = df["label"].map(LABEL2ID)
    train_df, val_df = split_by_sender(df, 0.15, args.seed)
    print(f"train {len(train_df)}, validation {len(val_df)} (validation senders are not in train)")

    tokenizer = AutoTokenizer.from_pretrained(args.base_model)
    model = AutoModelForSequenceClassification.from_pretrained(args.base_model)
    assert model.config.label2id == LABEL2ID, f"base model labels {model.config.label2id} != {LABEL2ID}"

    def encode(frame):
        ds = Dataset.from_pandas(frame[["body", "label"]], preserve_index=False)
        return ds.map(lambda b: tokenizer(b["body"], padding="max_length", truncation=True, max_length=MAX_LENGTH), batched=True)

    def compute_metrics(eval_pred):
        logits, labels = eval_pred
        return {"macro_f1": f1_score(labels, logits.argmax(axis=-1), average="macro")}

    trainer = Trainer(
        model=model,
        args=TrainingArguments(
            output_dir=os.path.join(args.output, "checkpoints"),
            eval_strategy="epoch",
            save_strategy="epoch",
            save_total_limit=1,
            load_best_model_at_end=True,
            metric_for_best_model="macro_f1",
            learning_rate=args.lr,
            per_device_train_batch_size=args.batch_size,
            per_device_eval_batch_size=args.batch_size,
            num_train_epochs=args.epochs,
            max_steps=args.max_steps,
            weight_decay=0.01,
            logging_steps=20,
            seed=args.seed,
            fp16=torch.cuda.is_available(),
            report_to=[],
        ),
        train_dataset=encode(train_df),
        eval_dataset=encode(val_df),
        compute_metrics=compute_metrics,
    )
    trainer.train()
    print("validation:", trainer.evaluate())

    trainer.save_model(args.output)
    tokenizer.save_pretrained(args.output)

    onnx_path = os.path.join(args.output, "sms_classifier.onnx")
    model = trainer.model.to("cpu").eval()
    sample = tokenizer("Your A/C XX1234 is debited for Rs. 500 via UPI", return_tensors="pt",
                       padding="max_length", truncation=True, max_length=MAX_LENGTH)
    torch.onnx.export(
        model,
        (sample["input_ids"], sample["attention_mask"]),
        onnx_path,
        input_names=["input_ids", "attention_mask"],
        output_names=["logits"],
        dynamic_axes={"input_ids": {0: "batch_size"}, "attention_mask": {0: "batch_size"}, "logits": {0: "batch_size"}},
        opset_version=18,  # what the current exporter produces; same as ML/new_model
        do_constant_folding=True,
    )
    print(f"saved {args.output} and {onnx_path}")


if __name__ == "__main__":
    main()
