'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        const tables = await queryInterface.showAllTables();
        if (!tables.includes('expenses')) return; // created later by sync() with the column

        const columns = await queryInterface.describeTable('expenses');
        if (!columns.source_ref) {
            await queryInterface.addColumn('expenses', 'source_ref', {
                type: Sequelize.STRING(64),
                allowNull: true,
            });
        }
        // Same name Sequelize gives the model index, so sync() and migrations agree.
        await queryInterface.sequelize.query(
            'CREATE UNIQUE INDEX IF NOT EXISTS expenses_user_id_source_ref ON expenses (user_id, source_ref)'
        );
    },

    async down(queryInterface) {
        await queryInterface.removeIndex('expenses', 'expenses_user_id_source_ref');
        await queryInterface.removeColumn('expenses', 'source_ref');
    },
};
