# flash-outlier-filter Specification

## Purpose

Defines the statistical >4σ flash outlier filter protecting `botardo` from executing orders on corrupted or anomalous exchange price spikes.

## Requirements

### Requirement: >4σ Flash Outlier Rejection

`evaluateFlashOutlier` MUST validate that `candidatePrice > 0`, `sigmaThreshold > 0`, and `referencePrices.length >= 5` (all positive), compute mean and population standard deviation (`σ`), accept prices within `<= sigmaThreshold * σ`, and reject prices exceeding `> sigmaThreshold * σ` (or differing from a flat zero-variance window) with `reason: 'FLASH_OUTLIER'`.

#### Scenario: Normal market tick within 4σ is accepted

- GIVEN reference prices `['100', '101', '99', '100.5', '99.5']` and candidate `'102'`
- WHEN `evaluateFlashOutlier` is evaluated
- THEN it SHALL return `{ accepted: true }` with finite `zScore <= 4`

#### Scenario: Flash crash or spike beyond 4σ is rejected

- GIVEN reference prices `['100', '101', '99', '100.5', '99.5']` and candidate `'120'` (or `'80'`)
- WHEN `evaluateFlashOutlier` is evaluated
- THEN it SHALL return `{ accepted: false, reason: 'FLASH_OUTLIER' }` with `zScore > 4`

#### Scenario: Insufficient history or non-positive price fails closed

- GIVEN fewer than 5 reference prices OR `candidatePrice <= 0`
- WHEN `evaluateFlashOutlier` is evaluated
- THEN it SHALL return `{ accepted: false }` (`'INSUFFICIENT_HISTORY'` or `'INVALID_INPUT'`)
