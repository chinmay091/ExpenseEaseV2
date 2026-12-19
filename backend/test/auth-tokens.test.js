import "./helpers/env.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import { createRequire } from "module";
import { Sequelize } from "sequelize";
import { resetDb, createUser, closeDb } from "./helpers/db.js";
import { signupUser, loginUser, refreshTokens, logoutUser } from "../src/services/auth.service.js";
import { generateRefreshToken, decodeToken } from "../src/utils/jwt.util.js";
import { RefreshToken, sequelize } from "../src/models/index.js";

const require = createRequire(import.meta.url);
const hashTokensMigration = require("../src/migrations/20261219000100-hash-refresh-tokens.cjs");

before(resetDb);
after(closeDb);

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
let n = 0;
const credentials = () => ({ name: "Test", email: `auth-${Date.now()}-${n++}@example.test`, password: "test-password-1" });

test("the database stores a hash of the refresh token, not the token itself", async () => {
    const { user, refreshToken } = await signupUser(credentials());
    const rows = await RefreshToken.findAll({ where: { userId: user.id } });
    assert.equal(rows.length, 1);
    assert.notEqual(rows[0].token, refreshToken);
    assert.equal(rows[0].token, sha256(refreshToken));
});

test("refresh rotates the token: the new one works, the old one is rejected", async () => {
    const { refreshToken } = await signupUser(credentials());
    const rotated = await refreshTokens({ refreshToken });
    assert.ok(rotated.accessToken);
    assert.notEqual(rotated.refreshToken, refreshToken);

    await assert.rejects(refreshTokens({ refreshToken }), /REFRESH_TOKEN_REVOKED/);
});

test("logout with a token revokes that token", async () => {
    const { user, refreshToken } = await signupUser(credentials());
    await logoutUser({ userId: user.id, refreshToken });
    assert.equal(await RefreshToken.count({ where: { userId: user.id } }), 0);
    await assert.rejects(refreshTokens({ refreshToken }), /REFRESH_TOKEN_REVOKED/);
});

test("two logins by the same user in the same second both succeed", async () => {
    const creds = credentials();
    await signupUser(creds);
    const [a, b] = await Promise.all([loginUser(creds), loginUser(creds)]);
    assert.notEqual(a.refreshToken, b.refreshToken);
});

test("migration hashes tokens stored before this change, and they keep working", async () => {
    const user = await createUser();
    const legacy = generateRefreshToken({ id: user.id });
    await RefreshToken.create({ token: legacy, userId: user.id, expiresAt: new Date(decodeToken(legacy).exp * 1000) });

    await hashTokensMigration.up(sequelize.getQueryInterface(), Sequelize);
    await hashTokensMigration.up(sequelize.getQueryInterface(), Sequelize); // safe to run twice

    const [row] = await RefreshToken.findAll({ where: { userId: user.id } });
    assert.equal(row.token, sha256(legacy));
    assert.ok((await refreshTokens({ refreshToken: legacy })).accessToken);
});
