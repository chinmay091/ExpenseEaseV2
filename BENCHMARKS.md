# Benchmarks

Accuracy only (no latency benchmarks for this project). Every number here comes from a
committed script, with the command, code version and data it was run on. Numbers are
reported as measured, including bad ones.

Machine for the runs below: AMD Ryzen 9 270 (16 threads), 15 GB RAM, NVIDIA GeForce RTX 5060
Laptop GPU, Windows 11 (10.0.26300), Node v24.8.0.

## 1. SMS transaction classifier

### What is measured

`backend/scripts/eval_sms.mjs` scores each message as NotTransaction / Debit / Credit in three ways:

| mode | what decides |
|---|---|
| `model` | the DistilBERT model alone (argmax of its 3 outputs) |
| `rules` | the app's pipeline with the model off: sender filter, keyword rules, regex |
| `pipeline` | the app's pipeline as shipped: sender filter, model + rules, amount extraction |

It reports precision / recall / F1 per class and for "is a transaction", the confusion matrix,
and for the two pipelines how often the extracted amount is right.

### Training data, in-distribution (training notebook): 0.99997 accuracy. Not a real-world number

- Source: `ML/sms_training2.ipynb` (notebooks are gitignored, so this cannot be re-run from the repo).
- Data: `ML/converted_messages_3class.csv`, 1,039,206 SMS (1,035,046 distinct). The author built it
  from real SMS on 4 people's phones and expanded it with GPT-generated messages; the file does
  not mark which rows are real. 300,000 were sampled and split 90/10 at random, so GPT variants
  of the same original message can sit on both sides of the split.
- Labels: Transaction / NotTransaction came with the dataset. `ML/relabel_dataset.py` split
  Transaction into Debit / Credit by keywords; 121,708 of the 592,766 transactions matched no
  keyword and were set to Credit by default (about 44% of all Credit labels).
- Result on the 30,000 validation messages: 29,999 correct.

  | true \ predicted | NotTransaction | Debit | Credit |
  |---|---|---|---|
  | NotTransaction | 12,815 | 0 | 0 |
  | Debit | 0 | 9,329 | 0 |
  | Credit | 1 | 0 | 7,855 |

This shows the model fits this dataset and its keyword labels. It is not a measurement on held-out real bank SMS.

### Real SMS (author's own inbox, hand-labeled): not measured yet

How the test set is made (run once, then the test set is frozen):

1. Export the inbox with the Android app "SMS Backup & Restore" (XML).
2. `python ML/sms_classifier/prepare_dataset.py <export.xml>` anonymizes it (account, card,
   reference and phone numbers, UPI ids, links, names in greetings) and writes
   `ML/sms_classifier/data/real_sms_unlabeled.csv`. The data folder is gitignored.
3. Label every row by hand (`label`, and `amount` for transactions); save as `real_sms_labeled.csv`.
4. `python ML/sms_classifier/split_dataset.py` splits by sender (all messages of one bank on
   one side) into `train.csv` / `test.csv` and prints the sha256 of `test.csv`. Record it below.
   Nothing is tuned on `test.csv`.

Runs to record (same frozen test set for all):

```
git worktree add ../ee-baseline 1ec4822
node backend/scripts/eval_sms.mjs --repo ../ee-baseline --out baseline.json    # code before the fixes
node backend/scripts/eval_sms.mjs --out fixed.json                             # tokenizer, balance-phrase and amount fixes
python ML/sms_classifier/train.py                                              # fine-tune on train.csv only
node backend/scripts/eval_sms.mjs --model ML/sms_model_finetuned/sms_classifier.onnx --out finetuned.json
```

| run | code | model | test set (sha256, size, labels) | model F1 | rules F1 | pipeline F1 | amount right |
|---|---|---|---|---|---|---|---|
| baseline | 1ec4822 | `ML/new_model/sms_classifier.onnx` (sha256 aed349018fc41326…) | not created yet | – | – | – | – |
| fixed | – | same | – | – | – | – | – |
| fine-tuned | – | `ML/sms_model_finetuned/sms_classifier.onnx` | – | – | – | – | – |

## 2. Budget forecast (next month's spending)

The budget engine is EWMA (`backend/src/services/budgetForecast.service.js`). An LSTM was
used before (`ML/budget-service/notebooks/train_lstm.py`) and was removed from the budget
path for the reasons below.

### LSTM training data

`python dataset_stats.py` (in `ML/budget-service/notebooks`, on the local, gitignored
`ML/budget-service/data/dataset.csv`, a synthetic dataset):

- 3,000 rows from 944 users, dates 2019-01-01 to 2023-11-06
- 70 training sequences, from the 38 users with at least 7 rows
- for those users, the median gap between consecutive rows is 150 days; 10% of gaps are
  25-35 days, so most "monthly" sequences span years
- at inference, 7 of the 9 input features were constants or fixed ratios of the amount
  (`backend/src/services/budgetLstm.service.js` at 1ec4822)

### LSTM response to made-up inputs

`node backend/scripts/eval_budget.mjs --lstm-repo <checkout of 1ec4822> --probe`
(LSTM code from 1ec4822; model `ML/budget-service/models/budget_lstm.onnx`, sha256
c69da4e92c679182…; EWMA from the working tree on top of 1ec4822). Each input is 6 months of spending:

| 6-month input | LSTM forecast | EWMA forecast |
|---|---|---|
| flat 100 | 2,198.52 | 100 |
| flat 3,000 | 2,541.43 | 3,000 |
| flat 50,000 | 3,019.14 | 50,000 |
| rising 1,000 to 6,000 | 2,597.95 | 4,261.77 |
| falling 6,000 to 1,000 | 2,581.64 | 2,794.11 |

The LSTM output stays between about 2,200 and 3,050 whatever the input. Because
`budget.service.js` never sets a budget below the forecast, this inflated small categories:
with the LSTM, the 300/month case in `backend/test/budget.test.js` got a budget of 2,223.47
(the test expects 315, which it gets with EWMA).

### Forecast error on real spending: not measured yet

From the same labeled SMS (all rows; the forecasters are not trained on them):

```
node backend/scripts/eval_budget.mjs --lstm-repo ../ee-baseline --out budget.json
```

Monthly total = hand-labeled Debit amounts per calendar month (India time); first and last
month of the export dropped as partial. Every month with at least 6 earlier months is forecast
from up to 12 earlier months (as in production) by EWMA, the LSTM and "same as last month".
Reports MAE and MAPE on the same months for all three.

| method | forecast months | MAE | MAPE |
|---|---|---|---|
| EWMA | – | – | – |
| LSTM (1ec4822) | – | – | – |
| last month | – | – | – |
