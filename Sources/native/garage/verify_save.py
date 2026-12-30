"""Compare one garage vehicle in two consistent, offline copies. Never prints item data or identities."""
import argparse
import hashlib
import sqlite3
from pathlib import Path


def snapshot(db, entity):
    """Include nested inventory and explicit parent edges. An owner alone proves no containment."""
    row = db.execute("""SELECT v.item_container_entity_id,s.vehicle_asset_id,v.data
        FROM vehicle_entity v JOIN vehicle_spawner s ON s.vehicle_entity_id=v.entity_id
        WHERE v.entity_id=? LIMIT 2""", (entity,)).fetchall()
    if len(row)!=1 or not row[0][0] or not row[0][1] or not isinstance(row[0][2],bytes) or not row[0][2]:
        raise ValueError("Missing or incomplete vehicle")
    container, asset, data = row[0]
    if container==entity:
        raise ValueError("Invalid container")
    db.row_factory = sqlite3.Row
    links = {}
    children = {}
    def connect(child,parent):
        if not child or not parent:
            return
        links.setdefault(child,set()).add(parent)
        children.setdefault(parent,set()).add(child)
    for child,parent in db.execute("SELECT id,parent_entity_id FROM entity WHERE parent_entity_id>0"):
        connect(child,parent)
    for child,parent in db.execute("""SELECT i.entity_id,c.entity_id FROM entity_inventory_component_entry i
        JOIN entity_component c ON c.id=i.entity_component_id WHERE c.name='Inventory'"""):
        connect(child,parent)
    connect(container,entity)
    items = {}
    queue = [(entity,container)]
    while queue:
        parent,key=queue.pop()
        if key in items or key==entity or links.get(key)!={parent} or len(items)>=4096:
            raise ValueError("Ambiguous, cyclic or oversized inventory")
        rows=db.execute("""SELECT CAST(e.class AS BLOB),i.* FROM entity e
            JOIN item_entity i ON i.entity_id=e.id WHERE e.id=? LIMIT 2""",(key,)).fetchall()
        if len(rows)!=1 or not rows[0][0]:
            raise ValueError("Incomplete saved item")
        fingerprint=hashlib.sha256()
        for value in rows[0]:
            raw=value if isinstance(value,bytes) else repr(value).encode()
            fingerprint.update(type(value).__name__.encode()+len(raw).to_bytes(8,'big')+raw)
        items[key]=(parent,fingerprint.digest())
        queue.extend((key,child) for child in children.get(key,()))
    return asset,container,items,hashlib.sha256(data).digest()


def read(path, vehicle):
    path=path.resolve(strict=True)
    if any(Path(str(path)+suffix).exists() for suffix in ['-wal','-shm','-journal']):
        raise ValueError("Use a consistent offline snapshot")
    stat=path.stat()
    db=sqlite3.connect(path.as_uri()+'?mode=ro&immutable=1',uri=True)
    try:
        db.execute("PRAGMA query_only=ON")
        db.execute("PRAGMA trusted_schema=OFF")
        result=snapshot(db,vehicle)
    finally:
        db.close()
    after=path.stat()
    if (stat.st_ino,stat.st_size,stat.st_mtime_ns)!=(after.st_ino,after.st_size,after.st_mtime_ns):
        raise ValueError("Snapshot changed")
    return result


def compare(before,after):
    a,b=before[2],after[2]
    return dict(same_asset=before[0]==after[0],same_container=before[1]==after[1],
                vehicle_blob_identical=before[3]==after[3],cargo_before=len(a)-1,cargo_after=len(b)-1,
                removed=len(a.keys()-b.keys()),added=len(b.keys()-a.keys()),
                changed=sum(a[k]!=b[k] for k in a.keys() & b.keys()))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("vehicle",type=int)
    parser.add_argument("before",type=Path)
    parser.add_argument("after",type=Path)
    opts=parser.parse_args()
    if opts.before.samefile(opts.after):
        parser.error("Choose two separate snapshots")
    diff=compare(read(opts.before,opts.vehicle),read(opts.after,opts.vehicle))
    print(diff)
    if any(diff[k] for k in ('removed','added','changed')) or not all(
            diff[k] for k in ('same_asset','same_container','vehicle_blob_identical')):
        raise SystemExit("Differences need review. A changed BLOB alone does not establish a loss.")
