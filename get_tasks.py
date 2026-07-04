import json
import sys

tasks_to_find = ["#484", "#486", "#487", "#488", "#489", "#490", "#492", "#493", "#494", "#496", "#497", "#498", "#499"]
result = {}

with open(".local/tasks/task-2285-descriptions.json", "r") as f:
    data = json.load(f)
    for key in tasks_to_find:
        if key in data:
            result[key] = data[key]
        else:
            result[key] = "NOT_FOUND"

print(json.dumps(result, indent=2))
