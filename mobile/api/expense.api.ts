import { api } from "./axios";

export type CreateExpensePayload = {
  amount: number;
  description?: string;
  type: "credit" | "debit";
  categoryId: string;
  sourceRef?: string; // identifies an imported SMS/email so re-imports are skipped
  date?: string; // ISO time the transaction happened
  receiptFileId?: string | null;
};

export type Expense = {
  id: string;
  amount: number;
  description: string;
  type: "credit" | "debit";
  categoryId: string;
  createdAt: string;
  receiptFileId?: string | null;
};

export type CreateExpenseResponse = {
  success: boolean;
  data?: Expense;
  skipped?: boolean;
  message?: string;
};

export type UpdateExpensePayload = {
  amount: number;
  description: string;
  type: "debit" | "credit";
  categoryId: string;
};

export const createExpense = async (
  payload: CreateExpensePayload
): Promise<CreateExpenseResponse> => {
  const response = await api.post("/expenses", payload);
  return response.data;
};

export const getExpenses = async (): Promise<Expense[]> => {
  const response = await api.get("/expenses");

  return response.data.data;
};

export const deleteExpense = async (id: string) => {
  await api.delete(`/expenses/${id}`);
};

export const updateExpense = async (id: string, payload: UpdateExpensePayload) => {
  const response = await api.patch(`/expenses/${id}`, payload);

  return response.data;
};