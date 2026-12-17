from fastapi import APIRouter, Depends

from app.firebase_auth import AuthenticatedUser, get_current_user

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


@router.get("/me")
def get_authenticated_profile(current_user: AuthenticatedUser = Depends(get_current_user)):
    return {
        "uid": current_user.uid,
        "email": current_user.email,
        "name": current_user.name,
        "email_verified": current_user.email_verified,
        "picture": current_user.picture,
    }
