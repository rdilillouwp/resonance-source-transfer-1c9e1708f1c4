import os

with open('all_imports.txt', 'r') as f:
    imports = set(line.strip() for line in f)

orphans = []

def check_file_orphaned(file_path):
    # Remove extension and normalize
    base_name = os.path.splitext(file_path)[0]
    
    # Check various ways it might be imported
    # 1. Exact path from root (if aliases are used, this might be tricky, but let's start simple)
    # 2. Relative path - this is hard to check globally without context
    # Better: check if the base name exists as a substring in any import
    
    # Most imports in this project seem to use @/ or relative paths
    # Let's check for the filename (without extension) in the imports list
    filename = os.path.basename(base_name)
    
    # This is a bit loose but helps find potential candidates
    found = False
    for imp in imports:
        if filename in imp:
            # Check if it's a likely match (ends with filename or filename + extension)
            if imp.endswith(filename) or ('/' + filename in imp):
                found = True
                break
    
    if not found:
        return True
    return False

with open('server_lib_files.txt', 'r') as f:
    for line in f:
        path = line.strip()
        if check_file_orphaned(path):
            orphans.append(path)

with open('client_components_files.txt', 'r') as f:
    for line in f:
        path = line.strip()
        if check_file_orphaned(path):
            orphans.append(path)

for orphan in orphans:
    print(orphan)
