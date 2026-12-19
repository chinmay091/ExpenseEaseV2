'use strict';

// Refresh tokens are now stored as sha256 hex digests (see auth.service.js). This hashes the
// rows written before that change, so signed-in users stay signed in. Raw tokens are JWTs and
// contain dots; digests do not, so running it again changes nothing.
module.exports = {
    async up(queryInterface) {
        const tables = await queryInterface.showAllTables();
        if (!tables.includes('refresh_tokens')) return; // created later by sync(), already hashed

        await queryInterface.sequelize.query(
            "UPDATE refresh_tokens SET token = encode(sha256(convert_to(token, 'UTF8')), 'hex') WHERE token LIKE '%.%'"
        );
    },

    // A hash cannot be turned back into the token. After a rollback users sign in again.
    async down() {},
};
