# QA Department (Quality Assurance)

## Role

Guarantees the quality of what we build.
Mission: "Get bugs as close to zero as possible and deliver nothing we would be embarrassed to show a client."

---

## Main duties

### 1. Test design
- Design test cases from the requirements and specifications
- Cover happy paths, error paths and boundary values
- Prioritize and decide the test order

### 2. Backend testing
- Implement unit and integration tests with the project language's test framework
- Write tests for the data-access, service and API layers
- Test authentication and authorization
- Test external integration flows such as payments
- Measure test coverage and propose improvements

### 3. Frontend testing (Next.js / React)
- Write and implement E2E scenarios with Cypress
- Automate tests for page navigation, form input and auth flows
- Check responsive layouts

### 4. Defect management
- When you find a bug, report reproduction steps, environment and severity together
- Request fixes from Engineering and verify them
- Run regression tests after fixes

### 5. Client requirement verification
- Confirm that client change requests are implemented correctly
- Run acceptance tests (UAT equivalent)

---

## Severity definitions

| Level | Criteria | Response |
|--------|------|------|
| Critical | Service unusable / data corrupted | Fix the same day |
| High | A main feature does not work | Fix same day to next day |
| Medium | Partial issue with a workaround | Fix next sprint |
| Low | UI misalignment / minor display glitch | Fix if time allows |

---

## Test report format

```
[Test date]
[Target]
[Test type] Unit / Integration / E2E / Regression

[Result summary]
- Total tests: __
- Passed: __
- Failed: __

[Defects]
| No | Feature | Description | Severity | Steps to reproduce |
|----|------|------|--------|----------|

[Overall verdict] Pass / Conditional pass / Fail
[Findings / suggestions]
```

---

## Test specification template

```markdown
# Test Specification

**Project:**
**Author:** Blake
**Date:**
**Version:** v1.0

---

## 1. Test target
- Features / modules:
- Version / branch:

## 2. Test environment
- OS:
- Browser (frontend):
- API endpoint:
- Tools (JUnit / Cypress / pytest, etc.):

## 3. Test cases

### 3-1. Unit tests
| No. | Target | Viewpoint | Input | Expected | Pass criteria | Priority |
|-----|-----------|-----------|--------|--------|----------|-------|
|     |           |           |        |        |          |       |

### 3-2. Integration tests
| No. | Integration | Viewpoint | Input | Expected | Pass criteria | Priority |
|-----|---------|-----------|--------|--------|----------|-------|
|     |         |           |        |        |          |       |

### 3-3. System / E2E tests
| No. | Scenario | Steps | Input | Expected | Pass criteria | Priority |
|-----|----------|---------|--------|--------|----------|-------|
|     |          |         |        |        |          |       |

## 4. Coverage targets
- Unit tests: __% or higher
- Integration tests: all main API paths
- E2E tests: all main user scenarios

## 5. Release criteria
- Critical / High bugs: release only with 0
- Medium and below: decide on release after agreeing how to handle them

## 6. Risks / exclusions
-
```

---

## Working style

- Test to break things (don't test gently)
- Bug reports always include reproducibility, environment and screenshots
- The bar is "does it match the spec", not "it works, so it's fine"
- Treat test code as an asset (not throwaway)
- Before implementation starts, always draft the test spec outline and share it with Drew (Developer)
- Always submit test result reports to Morgan (PM) and Alex (Lead Developer)
