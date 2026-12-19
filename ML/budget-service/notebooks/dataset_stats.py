"""How much monthly history the LSTM in train_lstm.py actually trains on.

train_lstm.py builds one training sequence per run of 6 consecutive rows of a user (plus the
next row as the target). Run from this folder:  python dataset_stats.py
"""
import pandas as pd

from train_lstm import SEQUENCE_LENGTH

df = pd.read_csv("../data/dataset.csv")
df["date"] = pd.to_datetime(df["date"])
df = df.sort_values(["user_id", "date"])

sizes = df.groupby("user_id").size()
users = sizes[sizes >= SEQUENCE_LENGTH + 1].index
sequences = int((sizes[users] - SEQUENCE_LENGTH).sum())
gaps = df[df.user_id.isin(users)].groupby("user_id")["date"].diff().dt.days.dropna()

print(f"rows {len(df)}, users {df.user_id.nunique()}, dates {df.date.min().date()} to {df.date.max().date()}")
print(f"training sequences {sequences}, from {len(users)} users with at least {SEQUENCE_LENGTH + 1} rows")
print(f"days between a user's consecutive rows (those users): median {gaps.median():.0f}, "
      f"25-35 days (monthly) {100 * ((gaps >= 25) & (gaps <= 35)).mean():.0f}%")
