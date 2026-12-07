#!/usr/bin/env python3
"""Read-only exact-tree overlap screening and account deletion inventory.
No checkout, merge, provider request, DB access, or source text output.
Line screening cannot establish semantic equivalence.
"""
import collections
import json
import re
import subprocess

BASE="7ad0f3b0a20307a0ddff4b70836e7c7be9ed7965"
NCR="c01cf3dd4183114929fb07386da5604b63f7f356"

def git(*args):
    return subprocess.check_output(["git", *args])

def tree(ref):
    rows={}
    for entry in git("ls-tree","-r","-z",ref).split(b"\0"):
        if not entry:
            continue
        meta,path=entry.split(b"\t",1)
        rows[path.decode("utf-8")]=meta.decode("ascii")
    return rows

def main():
    head=git("rev-parse","HEAD").decode().strip()
    base,ncr,candidate=map(tree,(BASE,NCR,head))
    paths=sorted(set(base)|set(ncr)|set(candidate))
    counts=collections.Counter()
    for path in paths:
        a,b,c=(t.get(path) for t in (base,ncr,candidate))
        group=("unchanged" if a==b else "identical_change") if b==c else "candidate_only" if a==b else "ncr_only" if a==c else "overlap"
        counts[group]+=1
        if group!="overlap":
            continue
        result={"path":path,"base":a,"ncr":b,"candidate":c,"state":"semantic_review_required"}
        patch=git("diff","--no-ext-diff","--no-renames","--unified=0",BASE,NCR,"--",path)
        if c and c.split()[1]=="blob" and b and b.split()[1]=="blob" and b"Binary files " not in patch:
            body=git("show",head+":"+path)
            if b"\0" not in body:
                lines=set(line.strip() for line in body.splitlines())
                added=[line[1:].strip() for line in patch.splitlines() if line.startswith(b"+") and not line.startswith(b"+++")]
                significant=[line for line in added if len(line)>12]
                result.update(ncr_added_lines=len(added),screened_lines=len(significant),exact_lines_not_found=sum(line not in lines for line in significant))
        print("OVERLAP",json.dumps(result,sort_keys=True))
    print("TREE_SUMMARY",json.dumps({"head":head,"base":BASE,"ncr":NCR,"counts":counts},sort_keys=True))
    # Candidate tracked application code only. A lexical inventory is not a
    # complete semantic call graph, and dynamic collection aliases need review.
    route_count=0
    direct=[]
    broad=[]
    for path,meta in sorted(candidate.items()):
        if not path.startswith(("frontend/app/","frontend/lib/","backend/")) or "/tests/" in path or not path.endswith((".js",".mjs",".ts",".py")) or meta.split()[1]!="blob":
            continue
        source=git("show",head+":"+path).decode("utf-8",errors="replace")
        if path.startswith("frontend/app/api/") and path.endswith("/route.js"):
            route_count+=1
        for match in re.finditer(r"""(?:collection\s*\(\s*['"]users['"]\s*\)|\[\s*['"]users['"]\s*\]|\.\s*users)\s*\.\s*(?:deleteOne|deleteMany|delete_one|delete_many|findOneAndDelete|find_one_and_delete|drop|replaceOne|replace_one)\s*\(""",source):
            direct.append({"path":path,"line":source.count("\n",0,match.start())+1})
        for match in re.finditer(r"\b(?:deleteOne|deleteMany|delete_one|delete_many|findOneAndDelete|find_one_and_delete|dropDatabase|drop_database|replaceOne|replace_one)\s*\(",source):
            broad.append({"path":path,"line":source.count("\n",0,match.start())+1})
    print("DELETION_INVENTORY",json.dumps({"native_route_modules":route_count,"direct_user_mutations":direct,"all_delete_replace_candidates":broad},sort_keys=True))
    # Any direct account deletion/replacement needs approved retention handling.
    if direct:
        raise SystemExit("Direct user deletion/replacement requires explicit review")

if __name__=="__main__":
    main()
