#!/usr/bin/env python3
"""Synthetic relational search proof. Not a client patch or MySQL benchmark."""
import sqlite3


def main():
    db = sqlite3.connect(':memory:')
    db.executescript('''
    PRAGMA foreign_keys=ON;
    CREATE TABLE business(id INTEGER PRIMARY KEY, active INTEGER NOT NULL);
    CREATE TABLE service_area(business_id INTEGER REFERENCES business(id), county INTEGER, category INTEGER,
      PRIMARY KEY(business_id,county,category));
    CREATE INDEX area_lookup ON service_area(county,category,business_id);
    ''')
    db.executemany('INSERT INTO business VALUES(?,1)', ((i,) for i in range(1,4601)))
    assignments = [(i, i % 12, i % 5) for i in range(1,4601)]
    assignments += [(1, 7, 3), (2, 7, 4), (2, 8, 3)]
    db.executemany('INSERT INTO service_area VALUES(?,?,?)', assignments)
    db.commit()
    query = '''SELECT b.id FROM business b WHERE b.active=1 AND EXISTS (
      SELECT 1 FROM service_area s WHERE s.business_id=b.id AND s.county=? AND s.category=?
    ) ORDER BY b.id'''
    before = tuple(db.execute('SELECT * FROM service_area ORDER BY 1,2,3'))
    def actual(county, category):
        return [r[0] for r in db.execute(query,(county,category))]
    checks = 0
    for c in range(14):
        for k in range(7):
            expected = sorted({i for i, county, category in assignments if (county,category)==(c,k)})
            assert actual(c,k) == expected, (c,k)
            checks += 1
    assert 1 in actual(7,3) and 2 not in actual(7,3)
    assert actual(99,99)==[]
    assert tuple(db.execute('SELECT * FROM service_area ORDER BY 1,2,3'))==before
    db.execute('INSERT INTO business VALUES(4601,1)')
    db.execute('INSERT INTO service_area VALUES(4601,13,6)')
    assert actual(13,6)==[4601]
    db.execute('UPDATE business SET active=0 WHERE id=4601')
    assert actual(13,6)==[]
    assert db.execute('PRAGMA foreign_key_check').fetchall()==[]
    print(f'PASS: {checks} county/category combinations; empty results, cross-assignment exclusion, original assignments preserved, future listing, inactive exclusion, integrity.')
    print('ENGINE=SQLite; SYNTHETIC_ONLY=true; CUSTOMER_SYSTEM_ACCESSED=false')

if __name__=='__main__':
    main()
