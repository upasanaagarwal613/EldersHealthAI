"""
Elder Health Risk & Care Requirement Machine Learning Training Pipeline
Trained on Clinical Dataset with Binary ADL Dependencies (0: Independent, 1: Dependent)
Algorithm: Multinomial Logistic Regression & Ridge Regularized Regression
"""

import os
import json
import joblib
import numpy as np
import pandas as pd
from sklearn.model_selection import train_test_split, cross_val_score, StratifiedKFold
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.preprocessing import LabelEncoder, StandardScaler
from sklearn.pipeline import Pipeline
from sklearn.metrics import (
    classification_report, confusion_matrix, accuracy_score, f1_score,
    r2_score, mean_squared_error, mean_absolute_error
)

DATA_PATH = os.path.join(os.path.dirname(__file__), "..", "data", "elder_health_data.csv")
ARTIFACTS_DIR = os.path.join(os.path.dirname(__file__), "artifacts")
os.makedirs(ARTIFACTS_DIR, exist_ok=True)

def train_and_evaluate():
    print(f"Loading data from {DATA_PATH}...")
    df = pd.read_csv(DATA_PATH)
    print(f"Dataset shape: {df.shape}")

    # Ensure required alias columns exist
    df_clean = df.copy()
    if 'dependency_status' in df_clean.columns and 'adl_status' not in df_clean.columns:
        df_clean['adl_status'] = df_clean['dependency_status'].map({0: 'Independent', 1: 'Dependent'})
    if 'health_score' in df_clean.columns and 'health_status_score_proxy' not in df_clean.columns:
        df_clean['health_status_score_proxy'] = df_clean['health_score']
    if 'health_risk_category' in df_clean.columns and 'health_risk_category_proxy' not in df_clean.columns:
        df_clean['health_risk_category_proxy'] = df_clean['health_risk_category']
    if 'care_requirement' in df_clean.columns and 'care_requirement_proxy' not in df_clean.columns:
        df_clean['care_requirement_proxy'] = df_clean['care_requirement']

    # Label Encoders
    le_gender = LabelEncoder()
    df_clean['gender_encoded'] = le_gender.fit_transform(df_clean['gender'])

    le_pain_loc = LabelEncoder()
    df_clean['pain_location_encoded'] = le_pain_loc.fit_transform(df_clean['pain_location'])

    # Target encoders
    target_risk_col = 'health_risk_category' if 'health_risk_category' in df_clean.columns else 'health_risk_category_proxy'
    target_care_col = 'care_requirement' if 'care_requirement' in df_clean.columns else 'care_requirement_proxy'
    target_score_col = 'health_score' if 'health_score' in df_clean.columns else 'health_status_score_proxy'

    le_risk = LabelEncoder()
    df_clean['risk_encoded'] = le_risk.fit_transform(df_clean[target_risk_col])

    le_care = LabelEncoder()
    df_clean['care_encoded'] = le_care.fit_transform(df_clean[target_care_col])

    encoded_features = [
        'age', 'gender_encoded', 'weight_kg', 'height_cm', 'BMI',
        'eating', 'bathing', 'dressing', 'toileting', 'moving', 'walking',
        'num_dependent_activities', 'adl_score', 'dependency_status',
        'hearing_impairment', 'depression_score', 'pain_present', 'pain_level', 'pain_location_encoded',
        'num_comorbidities', 'diabetes', 'hypertension', 'heart_disease',
        'arthritis', 'stroke', 'respiratory_disease', 'kidney_disease',
        'other_chronic_condition', 'medication_count', 'polypharmacy_flag'
    ]

    X = df_clean[encoded_features]
    y_risk = df_clean['risk_encoded']
    y_care = df_clean['care_encoded']
    y_score = df_clean[target_score_col]

    # Train / Test split
    X_train, X_test, y_risk_train, y_risk_test, y_care_train, y_care_test, y_score_train, y_score_test = train_test_split(
        X, y_risk, y_care, y_score, test_size=0.2, random_state=42, stratify=y_risk
    )

    print("\n--- 1. Training Health Risk Category Classifier (Multinomial Logistic Regression) ---")
    risk_model = Pipeline([
        ('scaler', StandardScaler()),
        ('classifier', LogisticRegression(max_iter=1000, random_state=42, solver='lbfgs'))
    ])
    risk_model.fit(X_train, y_risk_train)

    risk_pred = risk_model.predict(X_test)
    risk_acc = accuracy_score(y_risk_test, risk_pred)
    risk_f1 = f1_score(y_risk_test, risk_pred, average='weighted')
    risk_cm = confusion_matrix(y_risk_test, risk_pred).tolist()
    risk_cr = classification_report(y_risk_test, risk_pred, target_names=le_risk.classes_, output_dict=True)

    cv_scores_risk = cross_val_score(risk_model, X, y_risk, cv=StratifiedKFold(5, shuffle=True, random_state=42), scoring='accuracy')
    print(f"Risk Model Test Accuracy: {risk_acc:.4f}, CV Accuracy: {cv_scores_risk.mean():.4f} +/- {cv_scores_risk.std():.4f}")

    print("\n--- 2. Training Care Requirement Classifier (Multinomial Logistic Regression) ---")
    care_model = Pipeline([
        ('scaler', StandardScaler()),
        ('classifier', LogisticRegression(max_iter=1000, random_state=42, solver='lbfgs'))
    ])
    care_model.fit(X_train, y_care_train)

    care_pred = care_model.predict(X_test)
    care_acc = accuracy_score(y_care_test, care_pred)
    care_f1 = f1_score(y_care_test, care_pred, average='weighted')
    care_cm = confusion_matrix(y_care_test, care_pred).tolist()
    care_cr = classification_report(y_care_test, care_pred, target_names=le_care.classes_, output_dict=True)

    cv_scores_care = cross_val_score(care_model, X, y_care, cv=StratifiedKFold(5, shuffle=True, random_state=42), scoring='accuracy')
    print(f"Care Model Test Accuracy: {care_acc:.4f}, CV Accuracy: {cv_scores_care.mean():.4f} +/- {cv_scores_care.std():.4f}")

    print("\n--- 3. Training Health Status Score Regressor (Ridge Linear Regression) ---")
    score_model = Pipeline([
        ('scaler', StandardScaler()),
        ('regressor', Ridge(alpha=1.0, random_state=42))
    ])
    score_model.fit(X_train, y_score_train)

    score_pred = score_model.predict(X_test)
    score_r2 = r2_score(y_score_test, score_pred)
    score_mae = mean_absolute_error(y_score_test, score_pred)
    score_rmse = float(np.sqrt(mean_squared_error(y_score_test, score_pred)))
    print(f"Score Regressor R2: {score_r2:.4f}, MAE: {score_mae:.4f}, RMSE: {score_rmse:.4f}")

    # Feature Importance based on Logistic Regression Coefficients
    coef_risk = np.abs(risk_model.named_steps['classifier'].coef_)
    imp_risk = np.mean(coef_risk, axis=0)
    imp_risk = imp_risk / np.sum(imp_risk)
    feature_importances_risk = [
        {"feature": f, "importance": float(imp)}
        for f, imp in sorted(zip(encoded_features, imp_risk), key=lambda x: x[1], reverse=True)
    ]

    coef_care = np.abs(care_model.named_steps['classifier'].coef_)
    imp_care = np.mean(coef_care, axis=0)
    imp_care = imp_care / np.sum(imp_care)
    feature_importances_care = [
        {"feature": f, "importance": float(imp)}
        for f, imp in sorted(zip(encoded_features, imp_care), key=lambda x: x[1], reverse=True)
    ]

    # Save models using joblib
    joblib.dump(risk_model, os.path.join(ARTIFACTS_DIR, "risk_classifier.joblib"))
    joblib.dump(care_model, os.path.join(ARTIFACTS_DIR, "care_classifier.joblib"))
    joblib.dump(score_model, os.path.join(ARTIFACTS_DIR, "score_regressor.joblib"))

    # Save Encoders
    encoders = {
        "gender": {val: int(idx) for idx, val in enumerate(le_gender.classes_)},
        "pain_location": {val: int(idx) for idx, val in enumerate(le_pain_loc.classes_)},
        "risk_classes": list(le_risk.classes_),
        "care_classes": list(le_care.classes_),
        "feature_cols": encoded_features
    }

    with open(os.path.join(ARTIFACTS_DIR, "encoders.json"), "w", encoding="utf-8") as f:
        json.dump(encoders, f, indent=2)

    # Save complete evaluation metadata for dashboard
    metadata = {
        "dataset_summary": {
            "total_records": int(len(df_clean)),
            "age_mean": float(df_clean['age'].mean()),
            "age_min": int(df_clean['age'].min()),
            "age_max": int(df_clean['age'].max()),
            "gender_distribution": df_clean['gender'].value_counts().to_dict(),
            "risk_distribution": df_clean[target_risk_col].value_counts().to_dict(),
            "care_distribution": df_clean[target_care_col].value_counts().to_dict(),
            "adl_status_distribution": df_clean['adl_status'].value_counts().to_dict() if 'adl_status' in df_clean.columns else {},
            "dependency_status_distribution": df_clean['dependency_status'].value_counts().to_dict(),
            "adl_score_mean": float(df_clean['adl_score'].mean()),
            "health_status_score_mean": float(df_clean[target_score_col].mean()),
            "depression_score_mean": float(df_clean['depression_score'].mean()),
            "comorbidities_distribution": {
                "diabetes": int(df_clean['diabetes'].sum()),
                "hypertension": int(df_clean['hypertension'].sum()),
                "heart_disease": int(df_clean['heart_disease'].sum()),
                "arthritis": int(df_clean['arthritis'].sum()),
                "stroke": int(df_clean['stroke'].sum()),
                "respiratory_disease": int(df_clean['respiratory_disease'].sum()),
                "kidney_disease": int(df_clean['kidney_disease'].sum()),
                "other_chronic_condition": int(df_clean['other_chronic_condition'].sum())
            }
        },
        "model_performance": {
            "risk_classifier": {
                "model_type": "Multinomial Logistic Regression Classifier",
                "accuracy": float(risk_acc),
                "f1_score": float(risk_f1),
                "cv_accuracy_mean": float(cv_scores_risk.mean()),
                "cv_accuracy_std": float(cv_scores_risk.std()),
                "classes": list(le_risk.classes_),
                "confusion_matrix": risk_cm,
                "classification_report": risk_cr,
                "top_features": feature_importances_risk[:12]
            },
            "care_classifier": {
                "model_type": "Multinomial Logistic Regression Classifier",
                "accuracy": float(care_acc),
                "f1_score": float(care_f1),
                "cv_accuracy_mean": float(cv_scores_care.mean()),
                "cv_accuracy_std": float(cv_scores_care.std()),
                "classes": list(le_care.classes_),
                "confusion_matrix": care_cm,
                "classification_report": care_cr,
                "top_features": feature_importances_care[:12]
            },
            "score_regressor": {
                "model_type": "Ridge Linear Regressor (L2 Regularized)",
                "r2_score": float(score_r2),
                "mae": float(score_mae),
                "rmse": float(score_rmse)
            }
        }
    }

    with open(os.path.join(ARTIFACTS_DIR, "model_metadata.json"), "w", encoding="utf-8") as f:
        json.dump(metadata, f, indent=2)

    print("\nModels and metadata exported successfully to backend/artifacts/!")

if __name__ == "__main__":
    train_and_evaluate()
