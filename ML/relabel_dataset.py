"""
Script to relabel the SMS dataset from binary classification (Transaction/NotTransaction)
to 3-class classification (NotTransaction/Debit/Credit).

This script processes the existing dataset and determines the transaction type
based on explicit keywords in the message text.
"""

import pandas as pd
import re

# Input/Output paths
INPUT_PATH = 'converted_messages.csv'
OUTPUT_PATH = 'converted_messages_3class.csv'

# Keywords for transaction type detection
# DEBIT keywords - money going OUT
DEBIT_KEYWORDS = [
    r'\bdebited\b',
    r'\bspent\b',
    r'\bpaid\b',
    r'\bsent\b',
    r'\bwithdrawn\b',
    r'\bwithdrawal\b',
    r'\bpurchase\b',
    r'\btransferred\b',
    r'\bdeducted\b',
    r'\bpayment\s+of\b',
    r'\bdr\b(?!\w)',  # Dr. notation but not part of another word
]

# CREDIT keywords - money coming IN
CREDIT_KEYWORDS = [
    r'\bcredited\b',
    r'\breceived\b',
    r'\brefund\b',
    r'\bcashback\b',
    r'\bdeposited\b',
    r'\bdeposit\b',
    r'\bincoming\s+transfer\b',
    r'\bfunds\s+received\b',
    r'\breplenishment\b',
    r'\bcredit\s+of\b',
    r'\bdirect\s+deposit\b',
    r'\bcash\s+deposit\b',
    r'\bcrediting\b',
    r'\btransfer\b(?!red)',  # Transfer is often incoming in this dataset
]

def detect_transaction_type(message: str) -> str:
    """
    Determine if a transaction message is Debit or Credit.
    Returns 'Debit', 'Credit', or 'Unknown' if can't be determined.
    """
    text = message.lower()
    
    # Check for debit keywords
    has_debit = any(re.search(kw, text) for kw in DEBIT_KEYWORDS)
    
    # Check for credit keywords  
    has_credit = any(re.search(kw, text) for kw in CREDIT_KEYWORDS)
    
    # Decision logic:
    # - If only debit keywords: Debit
    # - If only credit keywords: Credit
    # - If both: Check which is more explicit (DEBITED/CREDITED are most explicit)
    # - If neither: Unknown
    
    if has_debit and not has_credit:
        return 'Debit'
    elif has_credit and not has_debit:
        return 'Credit'
    elif has_debit and has_credit:
        # Both present - use explicit keywords to decide
        if re.search(r'\bdebited\b', text):
            return 'Debit'
        elif re.search(r'\bcredited\b', text):
            return 'Credit'
        else:
            # Default to Debit if both present and no explicit keyword
            return 'Debit'
    else:
        return 'Unknown'


def relabel_dataset(input_path: str, output_path: str):
    """
    Read the original dataset and relabel Transaction messages as Debit or Credit.
    """
    print(f"Loading dataset from {input_path}...")
    df = pd.read_csv(input_path)
    
    print(f"Original dataset: {len(df)} rows")
    print(f"Labels: {df['Label'].value_counts().to_dict()}")
    
    # Create a new column for the 3-class label
    new_labels = []
    unknown_count = 0
    
    for idx, row in df.iterrows():
        if row['Label'] == 'NotTransaction':
            new_labels.append('NotTransaction')
        else:  # Transaction
            tx_type = detect_transaction_type(row['Message'])
            if tx_type == 'Unknown':
                unknown_count += 1
                # Default unknowns to Credit since most transactions in dataset are credits
                new_labels.append('Credit')
            else:
                new_labels.append(tx_type)
    
    df['Label'] = new_labels
    
    # Print statistics
    print(f"\nRelabeled dataset:")
    print(f"Labels: {df['Label'].value_counts().to_dict()}")
    print(f"Unknown transactions defaulted to Credit: {unknown_count}")
    
    # Save the relabeled dataset
    df.to_csv(output_path, index=False)
    print(f"\nSaved relabeled dataset to {output_path}")
    
    # Print some examples
    print("\n--- Sample Debit transactions ---")
    debit_samples = df[df['Label'] == 'Debit'].head(5)
    for _, row in debit_samples.iterrows():
        print(f"  {row['Message'][:100]}...")
    
    print("\n--- Sample Credit transactions ---")
    credit_samples = df[df['Label'] == 'Credit'].head(5)
    for _, row in credit_samples.iterrows():
        print(f"  {row['Message'][:100]}...")
    
    return df


if __name__ == '__main__':
    relabel_dataset(INPUT_PATH, OUTPUT_PATH)
