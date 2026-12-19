import "./env.js";
import pg from "pg";
import { sequelize, User, Category } from "../../src/models/index.js";

// Creates the test database on first use, then rebuilds every table from the models.
export const resetDb = async () => {
    const admin = new pg.Client({
        host: process.env.DB_HOST,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: "postgres",
    });
    await admin.connect();
    const { rowCount } = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [process.env.DB_NAME]);
    if (!rowCount) await admin.query(`CREATE DATABASE "${process.env.DB_NAME}"`);
    await admin.end();

    await sequelize.sync({ force: true });
};

let counter = 0;
export const createUser = () => {
    counter += 1;
    return User.create({ name: `Test User ${counter}`, email: `test${counter}-${Date.now()}@example.test` });
};

export const createCategory = (name = `Category ${Date.now()}-${Math.random()}`) => Category.create({ name });

export const closeDb = () => sequelize.close();
