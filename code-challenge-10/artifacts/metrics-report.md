# Fraud Scoring Metrics

- Total claims: 2000
- Fraud claims: 200
- Legitimate claims: 1800
- Unique members: 500
- Unique providers: 50

## Fraud breakdown
- duplicate_claim: 30
- rapid_resubmission: 30
- upcoding: 30
- unbundling: 25
- phantom_billing: 25
- weekend_anomaly: 20
- diagnosis_procedure_mismatch: 20
- amount_clustering: 20

## Model metrics
- Precision: 0.9804
- Recall: 1
- False positive rate: 0.0022
- Flagged claims: 204
- Average risk score: 1.847
- Average flagged risk score: 18.1078

## Target check
- Recall target met (>= 0.7): true
- False positive rate target met (<= 0.2): true

## Confusion matrix
- TP: 200
- FP: 4
- TN: 1796
- FN: 0
