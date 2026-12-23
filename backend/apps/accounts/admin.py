from django.contrib import admin

from apps.accounts.models import RoleAssignment


@admin.register(RoleAssignment)
class RoleAssignmentAdmin(admin.ModelAdmin):
    list_display = ("user", "role", "certame_scope_id", "orgao_scope_id", "mfa_enforced", "active")
    list_filter = ("role", "active", "mfa_enforced")
    search_fields = ("user__username", "user__email", "assigned_by_id")
