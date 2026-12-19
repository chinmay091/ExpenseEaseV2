import { DataTypes } from "sequelize";
import sequelize from "../config/database.js";

const Expense = sequelize.define(
  "Expense",
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    userId: {
      type: DataTypes.UUID,
      allowNull: false,
      field: "user_id",
      references: {
        model: "users",
        key: "id",
        onDelete: "CASCADE",
      },
    },
    amount: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
    },
    description: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    type: {
      type: DataTypes.ENUM("credit", "debit"),
      allowNull: false,
    },
    categoryId: {
      type: DataTypes.UUID,
      allowNull: true,
      field: "category_id",
      references: {
        model: "categories",
        key: "id",
        onDelete: "SET NULL",
      },
    },
    receiptFileId: {
      type: DataTypes.STRING,
      allowNull: true,
      field: "receipt_file_id",
    },
    // SHA-256 identifying the imported SMS or email; null for manual entries.
    sourceRef: {
      type: DataTypes.STRING(64),
      allowNull: true,
      field: "source_ref",
    },
  },
  {
    tableName: "expenses",
    timestamps: true,
    indexes: [
      {
        unique: true,
        fields: ["user_id", "source_ref"],
      },
    ],
  }
);

export default Expense;