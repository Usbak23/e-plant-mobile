import { schemaMigrations, addColumns } from '@nozbe/watermelondb/Schema/migrations'

export default schemaMigrations({
    migrations: [
        {
            // The QR scanner matches the card code ("code:version"), so the offline cache needs it
            toVersion: 3,
            steps: [
                addColumns({
                    table: 'tphs',
                    columns: [
                        { name: 'code', type: 'string', isOptional: true },
                    ],
                }),
            ],
        },
        {
            toVersion: 2,
            steps: [
                addColumns({
                    table: 'tphs',
                    columns: [
                        { name: 'print_version', type: 'number', isOptional: true },
                    ],
                }),
            ],
        },
    ],
})
