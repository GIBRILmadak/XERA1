/**
 * Petit client Supabase en mémoire pour les tests du serveur : les filtres et
 * écritures réellement utilisés par les routes, sans réseau.
 *
 *   const db = createFakeSupabase({ tables: { users: [...] }, sessions: { jeton: "id" } });
 *   db.tables.users  // lignes courantes
 *   db.failWith("push_deliveries", { code: "42P01", message: "…" })
 */

const { randomUUID } = require("node:crypto");

function createFakeSupabase({ tables = {}, sessions = {}, rpc = {}, storage = null } = {}) {
    const failures = new Map();
    const calls = [];

    class Query {
        constructor(table) {
            this.table = table;
            this.filters = [];
            this.orders = [];
            this.action = "select";
        }

        // ---- lecture et écriture
        select(_columns, options = {}) {
            if (this.action === "select") {
                this.head = options.head === true;
            }
            this.returning = true;
            this.wantCount = this.wantCount || options.count === "exact";
            return this;
        }
        insert(values) {
            this.action = "insert";
            this.values = [].concat(values);
            return this;
        }
        upsert(values, options = {}) {
            this.action = "upsert";
            this.values = [].concat(values);
            this.conflict = String(options.onConflict || "id").split(",").map((key) => key.trim());
            this.ignoreDuplicates = options.ignoreDuplicates === true;
            return this;
        }
        update(values) {
            this.action = "update";
            this.values = values;
            return this;
        }
        delete(options = {}) {
            this.action = "delete";
            this.wantCount = options.count === "exact";
            return this;
        }

        // ---- filtres
        where(test) {
            this.filters.push(test);
            return this;
        }
        eq(column, value) {
            return this.where((row) => row[column] === value);
        }
        in(column, values) {
            return this.where((row) => values.includes(row[column]));
        }
        is(column, value) {
            return this.where((row) => (row[column] ?? null) === value);
        }
        not(column, operator, value) {
            if (operator !== "is") throw new Error(`not(${operator}) non prévu dans le client de test`);
            return this.where((row) => (row[column] ?? null) !== value);
        }
        gte(column, value) {
            return this.where((row) => row[column] >= value);
        }
        gt(column, value) {
            return this.where((row) => row[column] > value);
        }
        lte(column, value) {
            return this.where((row) => row[column] <= value);
        }
        lt(column, value) {
            return this.where((row) => row[column] < value);
        }
        order(column, { ascending = true } = {}) {
            this.orders.push([column, ascending ? 1 : -1]);
            return this;
        }
        limit(count) {
            this.window = [0, count - 1];
            return this;
        }
        range(from, to) {
            this.window = [from, to];
            return this;
        }
        single() {
            this.one = "single";
            return this;
        }
        maybeSingle() {
            this.one = "maybe";
            return this;
        }

        run() {
            calls.push({ table: this.table, action: this.action });
            const failure = failures.get(this.table);
            if (failure) return { data: null, error: failure, count: null };
            const rows = (tables[this.table] ??= []);
            const matches = rows.filter((row) => this.filters.every((test) => test(row)));
            let data = matches;

            if (this.action === "insert") {
                data = this.values.map((values) => ({ id: randomUUID(), created_at: new Date().toISOString(), ...values }));
                rows.push(...data);
            } else if (this.action === "upsert") {
                data = [];
                for (const values of this.values) {
                    const existing = rows.find((row) => this.conflict.every((key) => row[key] === values[key]));
                    if (existing) {
                        if (this.ignoreDuplicates) continue;
                        Object.assign(existing, values);
                        data.push(existing);
                    } else {
                        const row = { created_at: new Date().toISOString(), ...values };
                        rows.push(row);
                        data.push(row);
                    }
                }
            } else if (this.action === "update") {
                matches.forEach((row) => Object.assign(row, this.values));
            } else if (this.action === "delete") {
                tables[this.table] = rows.filter((row) => !matches.includes(row));
            }

            const count = this.wantCount ? data.length : null;
            if (this.action === "select") {
                data = [...data].sort((a, b) => {
                    for (const [column, sign] of this.orders) {
                        if (a[column] === b[column]) continue;
                        return (a[column] > b[column] ? 1 : -1) * sign;
                    }
                    return 0;
                });
                if (this.window) data = data.slice(this.window[0], this.window[1] + 1);
                if (this.head) data = null;
            } else if (!this.returning) {
                data = null;
            }
            if (this.one && data) {
                if (data.length > 1 || (this.one === "single" && data.length === 0)) {
                    return { data: null, error: { code: "PGRST116", message: "single row expected" }, count };
                }
                data = data[0] || null;
            }
            return { data: data && structuredClone(data), error: null, count };
        }

        then(resolve, reject) {
            return Promise.resolve()
                .then(() => this.run())
                .then(resolve, reject);
        }
    }

    const removedFiles = [];
    const deletedAuthUsers = [];
    return {
        tables,
        calls,
        removedFiles,
        deletedAuthUsers,
        failWith(table, error) {
            if (error) failures.set(table, error);
            else failures.delete(table);
        },
        from: (table) => new Query(table),
        async rpc(name, params) {
            calls.push({ rpc: name, params });
            const failure = failures.get(name);
            if (failure) return { data: null, error: failure };
            if (!rpc[name]) return { data: null, error: { code: "PGRST202", message: `function ${name} does not exist` } };
            return { data: await rpc[name](params, tables), error: null };
        },
        storage: storage || {
            from: (bucket) => ({
                async remove(names) {
                    removedFiles.push(...names.map((name) => `${bucket}/${name}`));
                    return { data: names.map((name) => ({ name })), error: null };
                },
            }),
        },
        auth: {
            async getUser(token) {
                const id = sessions[token];
                return id
                    ? { data: { user: { id, email: `${id}@exemple.test` } }, error: null }
                    : { data: { user: null }, error: new Error("invalid token") };
            },
            admin: {
                async getUserById(id) {
                    return { data: { user: { id, email: "" } }, error: null };
                },
                async deleteUser(id) {
                    deletedAuthUsers.push(id);
                    return { data: {}, error: null };
                },
            },
        },
    };
}

/** Fait utiliser ce client par tout module chargé ensuite. */
function installFakeSupabase(client) {
    const id = require.resolve("@supabase/supabase-js");
    const real = require(id);
    require.cache[id].exports = { ...real, createClient: () => client };
}

module.exports = { createFakeSupabase, installFakeSupabase };
