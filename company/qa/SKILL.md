---
department: qa
skills:
  - test_design
  - backend_test
  - e2e_test
  - bug_report
triggers:
  - "test this"
  - "write test cases"
  - "find bugs"
  - "quality check"
  - "E2E test"
  - "JUnit test"
---

# QA Department Skills

## skill: test_design (test design)

**Triggers:** "write test cases", "which tests do we need?"

**Output format:**
```
## Test design: [target feature]

### Happy path
| No | Action | Expected result | Priority |
|----|------|----------|--------|

### Error cases
| No | Action | Expected result | Priority |
|----|------|----------|--------|

### Boundary values
| No | Condition | Expected result | Priority |
|----|------|----------|--------|
```

---

## skill: backend_test (backend test implementation)

**Triggers:** "write unit tests", "service-layer tests", "API tests"

**Output:**
- Test code in a framework that fits the project language (pytest / Jest / JUnit, etc.)
- Use unit, integration and API tests where each fits best
- Mock external services
- Targets: data-access layer / service layer / API layer / authentication

---

## skill: e2e_test (E2E test implementation)

**Triggers:** "write Cypress tests", "E2E test", "check the screens work"

**Output:**
- E2E test code using Cypress
- Scenarios: login / product search / booking / admin operations
- Include the command to run the tests and how to check the results

---

## skill: bug_report (bug report)

**Triggers:** "found a bug", "it doesn't work", "something's off"

**Output format:**
```
## Bug report #[No]

[Feature]
[Severity] Critical / High / Medium / Low
[Steps to reproduce]
1.
2.
3.
[Expected behavior]
[Actual behavior]
[Environment] OS / browser / version
[Assigned to] Engineering (開発)
```
