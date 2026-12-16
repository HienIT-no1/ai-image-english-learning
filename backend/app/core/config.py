from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    DATABASE_URL: str

    JWT_SECRET_KEY: str
    JWT_ALGORITHM: str
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int

    CLOUDINARY_CLOUD_NAME: str | None = None
    CLOUDINARY_API_KEY: str | None = None
    CLOUDINARY_API_SECRET: str | None = None
    AI_REFERENCE_ENABLED: bool = True

    VNPAY_TMN_CODE: str | None = None
    VNPAY_HASH_SECRET: str | None = None
    VNPAY_RETURN_URL: str = "http://127.0.0.1:8000/payments/vnpay/return"
    VNPAY_WEB_RESULT_URL: str = "http://127.0.0.1:3000/chu-de"
    # Explicit Sandbox demo mode: reconcile verified signed returns, including LAN URLs.
    VNPAY_SANDBOX_CONFIRM_RETURN: bool = False

    model_config = SettingsConfigDict(
        env_file=".env",
        extra="ignore"
    )


settings = Settings()
