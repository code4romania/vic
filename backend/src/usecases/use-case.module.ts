import { GetPendingApprovalsUseCase } from './dashboard/get-pending-approvals.usecase';
import { GetVolunteerEventsUseCase } from './volunteer/get-volunteer-events.usecase';
import { Module } from '@nestjs/common';
import { RegisterOrganizationUseCase } from './organization/register-organization.usecase';
import { UpdateOrganizationUseCase } from './organization/update-organization.usecase';
import { ListPendingValidationUseCase } from './organization/list-pending-validation.usecase';
import { ValidateOrganizationUseCase } from './organization/validate-organization.usecase';
import {
  SuspendOrganizationUseCase,
  UnsuspendOrganizationUseCase,
} from './organization/suspend-organization.usecase';
import { OrganizationGateService } from './organization/organization-gate.service';
import { MobileOwnershipService } from './volunteer/mobile-ownership.service';
import { ListTeamUseCase } from './team/list-team.usecase';
import { AddAdminUseCase } from './team/add-admin.usecase';
import { SendInviteUseCase } from './team/send-invite.usecase';
import { SetAdminStatusUseCase } from './team/set-admin-status.usecase';
import { TeamAccessHelper } from './team/team-access.helper';
import { MigrateIdentitiesUseCase } from './auth/migrate-identities.usecase';
import { AnnounceUseCase } from './auth/announce.usecase';
import { ConfirmEmailUseCase } from './auth/confirm-email.usecase';
import { RefreshSessionUseCase } from './auth/refresh-session.usecase';
import { LogoutUseCase } from './auth/logout.usecase';
import { SocialLoginUseCase } from './auth/social-login.usecase';
import { WebSocialLoginUseCase } from './auth/web-social-login.usecase';
import { NgoHubLoginUseCase } from './auth/ngohub-login.usecase';
import { RevokeNgoHubAdminUseCase } from './auth/revoke-ngohub-admin.usecase';
import { GetNgoHubLinkUseCase } from './auth/get-ngohub-link.usecase';
import { RegisterNgoHubOrganizationUseCase } from './organization/register-ngohub-organization.usecase';
import { NgoHubLogoFetcher } from './organization/ngohub-logo.fetcher';
import { AnafClient } from 'src/infrastructure/providers/anaf/anaf.client';
import { OrganizationAnafCheckService } from './organization/organization-anaf-check.service';
import { LinkNgoHubOrganizationsUseCase } from './organization/link-ngohub-organizations.usecase';
import { ApplyNgoHubLinksUseCase } from './organization/ngohub-link-sheet';
import { RequestLoginUseCase } from './auth/request-login.usecase';
import { LoginWithLinkUseCase } from './auth/login-with-link.usecase';
import { LoginWithCodeUseCase } from './auth/login-with-code.usecase';
import { CompleteLoginHelper } from './auth/complete-login.helper';
import { LinkExistingProfileHelper } from './auth/link-existing-profile.helper';
import { GetTokenInfoUseCase } from './auth/get-token-info.usecase';
import { ResendTokenUseCase } from './auth/resend-token.usecase';
import { ResendVerificationUseCase } from './auth/resend-verification.usecase';
import { WebSessionHelper } from './auth/web-session.helper';
import { AdminContextHelper } from './auth/token-purpose.helper';
import { AuthenticationModule } from 'src/modules/auth/auth.module';
import { ExceptionsModule } from 'src/infrastructure/exceptions/exceptions.module';
import { AccessRequestModule } from 'src/modules/access-request/access-request.module';
import { OrganizationModule } from 'src/modules/organization/organization.module';
import { UserModule } from 'src/modules/user/user.module';
import { CreateAccessCodeUseCase } from './access-code/create-access-code.usecase';
import { DeleteAccessCodeUseCase } from './access-code/delete-access-code.usecase';
import { GetAccessCodeUseCase } from './access-code/get-access-code.usecase';
import { GetAllAccessCodeUseCase } from './access-code/get-all-access-codes.usecase';
import { UpdateAccessCodeUseCase } from './access-code/update-access-code.usecase';
import { CreateAccessRequestUseCase } from './access-request/create-access-request.usecase';
import { DeleteAccessRequestUseCase } from './access-request/delete-access-request.usecase';
import { GetAccessRequestUseCase } from './access-request/get-access-request.usecase';
import { GetOrganizationUseCaseService } from './organization/get-organization.usecase';
import { CreateOrganizationStructureUseCase } from './organization/organization-structure/create-organization-structure.usecase';
import { DeleteOrganizationStructureUseCase } from './organization/organization-structure/delete-organization-structure.usecase';
import { GetAllOrganizationStructureUseCase } from './organization/organization-structure/get-all-organization-structure.usecase';
import { UpdateOrganizationStructureUseCase } from './organization/organization-structure/update-organization-structure.usecase';
import { ApproveAccessRequestUseCase } from './access-request/approve-access-request.usecase';
import { RejectAccessRequestUseCase } from './access-request/reject-access-request.usecase';
import { GetManyNewAccessRequestsUseCase } from './access-request/get-many-new-access-requests.usecase';
import { GetManyRejectedAccessRequestsUseCase } from './access-request/get-many-rejected-access-requests.usecase';
import { CreateRegularUsereUseCaseService } from './user/create-regular-user.usecase';
import { GetOneOrganizationStructureUseCase } from './organization/organization-structure/get-one-organization-structure.usecase';
import { LocationModule } from 'src/modules/location/location.module';
import { GetCitiesUseCase } from './location/get-citties.usecase';
import { GetCountiesUseCase } from './location/get-counties.usecase';
import { ActivityTypeModule } from 'src/modules/activity-type/activity-type.module';
import { CreateActivityTypeUseCase } from './activity-type/create-activity-type.usecase';
import { UpdateActivityTypeUseCase } from './activity-type/update-activity-type.usecase';
import { ActivateActivityTypeUseCase } from './activity-type/activate-activity-type.usecase';
import { ArchiveActivityTypeUseCase } from './activity-type/archive-activity-type.usecase';
import { GetOneActivityTypeUseCase } from './activity-type/get-one-activity-type.usecase';
import { GetManyActivityTypeUseCase } from './activity-type/get-all-activity-type.usecase';
import { GetAllOrganizationStructureByTypeUseCase } from './organization/organization-structure/get-all-organization-structure-by-type.usecase';
import { VolunteerModule } from 'src/modules/volunteer/volunteer.module';
import { GetOneRegularUserUseCase } from './user/get-one-regular-user.usecase';
import { CreateVolunteerUseCase } from './volunteer/create-volunteer.usecase';
import { GetOneVolunteerUsecase } from './volunteer/get-one-volunteer.usecase';
import { CreateVolunteerProfileUseCase } from './volunteer/create-volunteer-profile.usecase';
import { GetManyVolunteersUseCase } from './volunteer/get-many-volunteers.usecase';
import { ArchiveVolunteerUsecase } from './volunteer/archive-volunteer.usescase';
import { BlockVolunteerUsecase } from './volunteer/block-volunteer.usecase';
import { ActivateVolunteerUsecase } from './volunteer/activate-volunteer.usecase';
import { UpdateVolunteerProfileUsecase } from './volunteer/update-volunteer-profile.usecase';
import { AddVolunteerUseCase } from './volunteer/add-volunteer.usecase';
import { ImportVolunteersUseCase } from './volunteer/import-volunteers.usecase';
import { UpdateVolunteerDetailsUsecase } from './volunteer/update-volunteer-details.usecase';
import { AnnouncementModule } from 'src/modules/announcement/announcement.module';
import { GetOneAnnouncementUseCase } from './announcement/get-one-announcement.usecase';
import { GetManyAnnouncementUseCase } from './announcement/get-many-announcement.usecase';
import { CreateAnnouncementUseCase } from './announcement/create-announcement.usecase';
import { UpdateAnnouncementUseCase } from './announcement/update-announcement.usecase';
import { ChangeAnnouncementStatusUseCase } from './announcement/change-announcement-status.usecase';
import { DeleteAnnouncementUseCase } from './announcement/delete-announcement.usecase';
import { EventModule } from 'src/modules/event/event.module';
import { CreateEventUseCase } from './event/create-event.usecase';
import { GetOneEventUseCase } from './event/get-one-event.usecase';
import { UpdateEventUseCase } from './event/update-event.usecase';
import { PublishEventUseCase } from './event/publish-event.usecase';
import { ArchiveEventUseCase } from './event/archive-event.usecase';
import { DeleteEventUseCase } from './event/delete-event.usecase';
import { CreateEventRSVPUseCase } from './event/RSVP/create-rsvp.usecase';
import { GetOneEventRSVPUseCase } from './event/RSVP/get-one-rsvp.usecase';
import { DeleteEventRSVPUseCase } from './event/RSVP/delete-rsvp.usecase';
import { GetAccessRequestsForDownloadUseCase } from './access-request/get-many-for-download-access-requests.usecase';
import { GetVolunteersForDownloadUseCase } from './volunteer/get-many-for-download-volunteer.usecase';
import { GetManyEventRSVPUseCase } from './event/RSVP/get-many-rsvp.usecase';
import { GetEventCandidatesUseCase } from './event/RSVP/get-event-candidates.usecase';
import { AddVolunteersToEventUseCase } from './event/RSVP/add-volunteers-to-event.usecase';
import { DownloadEventRegistrationsUseCase } from './event/RSVP/download-registrations.usecase';
import { GetManyEventRegistrationsUseCase } from './event/RSVP/get-many-event-registrations.usecase';
import { DecideEventRegistrationUseCase } from './event/RSVP/decide-event-registration.usecase';
import { GetManyEventUseCase } from './event/get-many-event.usecase';
import { GetEventCountersUseCase } from './event/get-event-counters.usecase';
import { GetManyForDownloadEventUseCase } from './event/get-many-for-download-event.usecase';
import { CreateActivityLogByAdmin } from './activity-log/create-activity-log-by-admin.usecase';
import { ActivityLogModule } from 'src/modules/activity-log/activity-log.module';
import { GetOneActivityLogUsecase } from './activity-log/get-one-activity-log.usecase';
import { UpdateActivityLogUsecase } from './activity-log/update-activity-log.usecase';
import { ApproveActivityLogUsecase } from './activity-log/approve-activity-log.usecase';
import { RejectActivityLogUsecase } from './activity-log/reject-activity-log.usecase';
import { GetManyActivityLogsUsecase } from './activity-log/get-many-activity-logs.usecase';
import { GetManyAdminUsersUseCase } from './user/get-many-admin-users.usecase';
import { ActionsArchiveModule } from 'src/modules/actions-archive/actions-archive.module';
import { GetManyActionsArchiveUseCase } from './actions-archive/get-many-actions-archive.usecase';
import { GetActivityLogCountersUsecase } from './activity-log/get-activity-log-counters.usecase';
import { GetManyForDownloadEventRSVPUseCase } from './event/RSVP/get-many-for-download-rsvp.usecase';
import { DashboardModule } from 'src/modules/dashboard/dashboard.module';
import { GetDashboardVolunteerStatusTimeseriesUsecase } from './dashboard/get-dashboard-volunteer-status-timeseries.usecase';
import { GetDashboardVolunteerGroupedUsecase } from './dashboard/get-dashboard-volunteers-grouped.usecase';
import { GetDashboardVolunteersHoursUseCase } from './dashboard/get-dashboard-volunteers-hours.usecase';
import { GetDashboardVolunteersStatusUseCase } from './dashboard/get-dashboard-volunteers-status.usecase';
import { GetManyForDownloadActivityLogUseCase } from './activity-log/get-many-for-download-activity-log.usecase';
import { GetActivityLogCountUsecase } from './activity-log/get-activity-log-count.usecase';
import { RegisterDevicePushTokenUseCase } from './push-notifications/register-device-push-token.usecase';
import { NotificationsModule } from 'src/modules/notifications/notifications.module';
import { UnregisterDevicePushTokenUseCase } from './push-notifications/unregister-device-push-token.usecase';
import { GetCitiesByCountyIdUseCase } from './location/get-cities-by-county-id.usecase';
import { GetOrganizationsUseCase } from './organization/get-organizations.usecase';
import { GetOrganizationWithEventsUseCase } from './organization/get-organization-with-events.usecase';
import { JoinOrganizationByAccessCodeUsecase } from './volunteer/join-organization-by-access-code.usecase';
import { CancelAccessRequestUsecase } from './access-request/cancel-access-request.usecase';
import { SwitchOrganizationUsecase } from './organization/switch-organization.usecase';
import { GetVolunteerProfileUsecase } from './volunteer/get-volunteer-profile.usecase';
import { GetMyEventsUsecase } from './event/get-my-events.usecase';
import { GetMyEventsCountsUsecase } from './event/get-my-events-counts.usecase';
import { GetOneEventWithVolunteerStatusUsecase } from './event/get-one-event-with-volunteer-status.usecase';
import { CreateActivityLogByRegularUser } from './activity-log/create-activity-log-by-regular-user.usecase';
import { GetEventsByOrganizationUsecase } from './event/get-events-by-organization.usecase';
import { CancelActivityLogUsecase } from './activity-log/cancel-activity-log.usecase';
import { DocumentsModule } from 'src/modules/documents/documents.module';
import { GetManyContractsUsecase } from './documents/get-many-contracts.usecase';
import { CountContractsByStatusUsecase } from './documents/count-contracts-by-status.usecase';
import { ContractModelsUsecase } from './documents/contract-models.usecase';
import { GetOneContractUsecase } from './documents/get-one-contract.usecase';
import { GetContractFileUsecase } from './documents/get-contract-file.usecase';
import { GetContractsForDownloadUsecase } from './documents/get-contracts-for-download.usecase';
import { DeleteContractUsecase } from './documents/delete-contract.usecase';
import { UploadContractUsecase } from './documents/upload-contract.usecase';
import { SensitiveActionUsecase } from './security/sensitive-action.usecase';
import { ChangeEmailUsecase } from './security/change-email.usecase';
import { DeleteOrganizationUsecase } from './security/delete-organization.usecase';
import { OrganizationBackupUsecase } from './security/organization-backup.usecase';
import { GetDashboardOverviewUsecase } from './dashboard/get-dashboard-overview.usecase';
import { DeleteVolunteerUsecase } from './volunteer/delete-volunteer.usecase';
import { CertificateUsecase } from './documents/certificate.usecase';
import { GetVolunteerContractHistoryUsecase } from './documents/get-volunteer-contract-history.usecase';
import { UpdateRegularUserUsecase } from './user/update-regular-user.usecase';
import { SetUserLanguageUseCase } from './user/set-user-language.usecase';
import { GetVolunteerMonthlyNewsStatisticsUsecase } from './dashboard/get-volunteer-monthly-news.usecase';
import { GetVicStatisticsUsecase } from './dashboard/get-vic-statistics.usecase';
import { RespondToAnnouncementUseCase } from './announcement/respond-to-announcement.usecase';
import {
  ListAdminOrganizationsUseCase,
  ListAdminVolunteersUseCase,
} from './admin/list-admin-overview.usecase';
import { GetVolunteerPersonalStatisticsUsecase } from './dashboard/get-volunteer-personal-statistics.usecase';
import { GetVolunteerReportUseCase } from './volunteer/get-volunteer-report.usecase';
import { GetAnnouncementCountersUseCase } from './announcement/get-announcement-counters.usecase';
import { GetAnnouncementResponsesUseCase } from './announcement/get-announcement-responses.usecase';
import { GetManyAnouncementsByUserAsUsecase } from './announcement/get-many-anouncements-by-user.usecase';
import { LeaveOrganizationUsecase } from './organization/leave-organization.usecase';
import { RejoinOrganizationUsecase } from './organization/rejoin-organization.usecase';
import { UpdateSettingsUsecase } from './notifications-settings/update-settings.usecase';
import { GetVolunteersUserDataForNotificationsUsecase } from './volunteer/get-volunteers-user-data-for-notifications.usecase';
import { GetManyNewsUsecase } from './actions-archive/get-many-news.usecase';
import { GetUnreadNewsCountUsecase } from './actions-archive/get-unread-news-count.usecase';
import { MarkNewsSeenUsecase } from './actions-archive/mark-news-seen.usecase';
import { GetVolunteerOrganizationStatusUsecase } from './volunteer/get-volunteer-organization-status.usecase';
import { GetOneRegularUserProfileUseCase } from './user/get-regule-user-profile.usecase';
import { SyncUserOrganizationsUsecase } from './user/sync-user-organizations.usecase';
import { GetRejectedAccessRequestUsecase } from './access-request/get-rejected-access-request.usecase';
import { DeleteAccountRegularUserUsecase } from './user/delete-account.usecase';
import { FinishOldAccountDeletionsUseCase } from './user/finish-old-account-deletions.usecase';

@Module({
  imports: [
    ExceptionsModule,
    AuthenticationModule,
    OrganizationModule,
    UserModule,
    AccessRequestModule,
    LocationModule,
    ActivityTypeModule,
    VolunteerModule,
    AnnouncementModule,
    EventModule,
    ActivityLogModule,
    ActionsArchiveModule,
    DashboardModule,
    NotificationsModule,
    DocumentsModule,
  ],
  providers: [
    // Organizations: registration, validation, gates
    RegisterOrganizationUseCase,
    UpdateOrganizationUseCase,
    ListPendingValidationUseCase,
    ValidateOrganizationUseCase,
    SuspendOrganizationUseCase,
    UnsuspendOrganizationUseCase,
    OrganizationGateService,
    MobileOwnershipService,
    // Team
    ListTeamUseCase,
    AddAdminUseCase,
    SendInviteUseCase,
    SetAdminStatusUseCase,
    TeamAccessHelper,
    // Auth
    MigrateIdentitiesUseCase,
    AnnounceUseCase,
    ConfirmEmailUseCase,
    RefreshSessionUseCase,
    LogoutUseCase,
    SocialLoginUseCase,
    WebSocialLoginUseCase,
    NgoHubLoginUseCase,
    RevokeNgoHubAdminUseCase,
    GetNgoHubLinkUseCase,
    NgoHubLogoFetcher,
    AnafClient,
    OrganizationAnafCheckService,
    RegisterNgoHubOrganizationUseCase,
    LinkNgoHubOrganizationsUseCase,
    ApplyNgoHubLinksUseCase,
    RequestLoginUseCase,
    LoginWithLinkUseCase,
    LoginWithCodeUseCase,
    CompleteLoginHelper,
    LinkExistingProfileHelper,
    GetTokenInfoUseCase,
    ResendTokenUseCase,
    ResendVerificationUseCase,
    WebSessionHelper,
    AdminContextHelper,
    // Organization
    GetOrganizationUseCaseService,
    GetOrganizationsUseCase,
    GetOrganizationWithEventsUseCase,
    SwitchOrganizationUsecase,
    LeaveOrganizationUsecase,
    RejoinOrganizationUsecase,
    // Access Codes
    CreateAccessCodeUseCase,
    UpdateAccessCodeUseCase,
    GetAccessCodeUseCase,
    GetAllAccessCodeUseCase,
    DeleteAccessCodeUseCase,
    // Organization structure
    CreateOrganizationStructureUseCase,
    GetAllOrganizationStructureUseCase,
    GetOneOrganizationStructureUseCase,
    DeleteOrganizationStructureUseCase,
    UpdateOrganizationStructureUseCase,
    GetAllOrganizationStructureByTypeUseCase,
    // User
    CreateRegularUsereUseCaseService,
    GetOneRegularUserUseCase,
    GetManyAdminUsersUseCase,
    UpdateRegularUserUsecase,
    SetUserLanguageUseCase,
    GetOneRegularUserProfileUseCase,
    SyncUserOrganizationsUsecase,
    DeleteAccountRegularUserUsecase,
    FinishOldAccountDeletionsUseCase,
    // Access Requests
    GetManyNewAccessRequestsUseCase,
    GetManyRejectedAccessRequestsUseCase,
    CreateAccessRequestUseCase,
    GetAccessRequestUseCase,
    DeleteAccessRequestUseCase,
    ApproveAccessRequestUseCase,
    RejectAccessRequestUseCase,
    GetAccessRequestsForDownloadUseCase,
    JoinOrganizationByAccessCodeUsecase,
    CancelAccessRequestUsecase,
    GetRejectedAccessRequestUsecase,
    // Location
    GetCitiesUseCase,
    GetCountiesUseCase,
    GetCitiesByCountyIdUseCase,
    // Activity Types
    CreateActivityTypeUseCase,
    UpdateActivityTypeUseCase,
    ActivateActivityTypeUseCase,
    ArchiveActivityTypeUseCase,
    GetOneActivityTypeUseCase,
    GetManyActivityTypeUseCase,
    // Volunteers
    GetOneVolunteerUsecase,
    CreateVolunteerUseCase,
    ArchiveVolunteerUsecase,
    BlockVolunteerUsecase,
    ActivateVolunteerUsecase,
    CreateVolunteerProfileUseCase,
    GetManyVolunteersUseCase,
    UpdateVolunteerProfileUsecase,
    UpdateVolunteerDetailsUsecase,
    AddVolunteerUseCase,
    GetVolunteerEventsUseCase,
    GetPendingApprovalsUseCase,
    ImportVolunteersUseCase,
    GetVolunteersForDownloadUseCase,
    GetVolunteerProfileUsecase,
    GetVolunteersUserDataForNotificationsUsecase,
    GetVolunteerOrganizationStatusUsecase,
    // Announcement
    GetOneAnnouncementUseCase,
    GetManyAnnouncementUseCase,
    CreateAnnouncementUseCase,
    UpdateAnnouncementUseCase,
    ChangeAnnouncementStatusUseCase,
    DeleteAnnouncementUseCase,
    GetManyAnouncementsByUserAsUsecase,
    RespondToAnnouncementUseCase,
    GetAnnouncementResponsesUseCase,
    GetAnnouncementCountersUseCase,
    ListAdminOrganizationsUseCase,
    ListAdminVolunteersUseCase,
    GetVolunteerReportUseCase,
    GetVolunteerPersonalStatisticsUsecase,
    // Events
    CreateEventUseCase,
    GetOneEventUseCase,
    UpdateEventUseCase,
    DeleteEventUseCase,
    PublishEventUseCase,
    ArchiveEventUseCase,
    GetManyForDownloadEventUseCase,
    GetManyEventUseCase,
    GetEventCountersUseCase,
    GetMyEventsUsecase,
    GetMyEventsCountsUsecase,
    GetOneEventWithVolunteerStatusUsecase,
    GetEventsByOrganizationUsecase,
    // Events RSVP
    CreateEventRSVPUseCase,
    GetManyEventRegistrationsUseCase,
    DecideEventRegistrationUseCase,
    GetOneEventRSVPUseCase,
    DeleteEventRSVPUseCase,
    GetManyEventRSVPUseCase,
    GetEventCandidatesUseCase,
    AddVolunteersToEventUseCase,
    DownloadEventRegistrationsUseCase,
    GetManyForDownloadEventRSVPUseCase,
    // Activity Log
    CreateActivityLogByAdmin,
    GetOneActivityLogUsecase,
    UpdateActivityLogUsecase,
    ApproveActivityLogUsecase,
    RejectActivityLogUsecase,
    GetManyActivityLogsUsecase,
    GetActivityLogCountersUsecase,
    GetManyForDownloadActivityLogUseCase,
    GetActivityLogCountUsecase,
    CreateActivityLogByRegularUser,
    CancelActivityLogUsecase,
    // Actions Archive
    GetManyActionsArchiveUseCase,
    GetManyNewsUsecase,
    GetUnreadNewsCountUsecase,
    MarkNewsSeenUsecase,
    // Dashboard
    GetDashboardVolunteerStatusTimeseriesUsecase,
    GetDashboardVolunteerGroupedUsecase,
    GetDashboardVolunteersHoursUseCase,
    GetDashboardVolunteersStatusUseCase,
    // Push Notifications
    RegisterDevicePushTokenUseCase,
    UnregisterDevicePushTokenUseCase,
    GetVolunteerMonthlyNewsStatisticsUsecase,
    GetVicStatisticsUsecase,
    // Contracts
    GetManyContractsUsecase,
    CountContractsByStatusUsecase,
    ContractModelsUsecase,
    GetOneContractUsecase,
    GetContractFileUsecase,
    GetContractsForDownloadUsecase,
    DeleteContractUsecase,
    UploadContractUsecase,
    SensitiveActionUsecase,
    ChangeEmailUsecase,
    DeleteOrganizationUsecase,
    OrganizationBackupUsecase,
    GetDashboardOverviewUsecase,
    DeleteVolunteerUsecase,
    CertificateUsecase,
    GetVolunteerContractHistoryUsecase,
    // Notifications
    UpdateSettingsUsecase,
  ],
  exports: [
    // Organizations: registration, validation, gates
    RegisterOrganizationUseCase,
    UpdateOrganizationUseCase,
    ListPendingValidationUseCase,
    ValidateOrganizationUseCase,
    SuspendOrganizationUseCase,
    UnsuspendOrganizationUseCase,
    OrganizationGateService,
    MobileOwnershipService,
    // Team
    ListTeamUseCase,
    AddAdminUseCase,
    SendInviteUseCase,
    SetAdminStatusUseCase,
    // Auth
    MigrateIdentitiesUseCase,
    AnnounceUseCase,
    ConfirmEmailUseCase,
    RefreshSessionUseCase,
    LogoutUseCase,
    SocialLoginUseCase,
    WebSocialLoginUseCase,
    NgoHubLoginUseCase,
    RevokeNgoHubAdminUseCase,
    GetNgoHubLinkUseCase,
    RegisterNgoHubOrganizationUseCase,
    LinkNgoHubOrganizationsUseCase,
    ApplyNgoHubLinksUseCase,
    RequestLoginUseCase,
    LoginWithLinkUseCase,
    LoginWithCodeUseCase,
    CompleteLoginHelper,
    LinkExistingProfileHelper,
    GetTokenInfoUseCase,
    ResendTokenUseCase,
    ResendVerificationUseCase,
    // Organization
    GetOrganizationUseCaseService,
    GetOrganizationsUseCase,
    GetOrganizationWithEventsUseCase,
    SwitchOrganizationUsecase,
    LeaveOrganizationUsecase,
    RejoinOrganizationUsecase,
    // Access Codes
    CreateAccessCodeUseCase,
    UpdateAccessCodeUseCase,
    GetAccessCodeUseCase,
    GetAllAccessCodeUseCase,
    DeleteAccessCodeUseCase,
    // Organization Structure
    CreateOrganizationStructureUseCase,
    GetAllOrganizationStructureUseCase,
    GetOneOrganizationStructureUseCase,
    DeleteOrganizationStructureUseCase,
    UpdateOrganizationStructureUseCase,
    GetAllOrganizationStructureByTypeUseCase,
    // User
    CreateRegularUsereUseCaseService,
    GetOneRegularUserUseCase,
    GetManyAdminUsersUseCase,
    UpdateRegularUserUsecase,
    SetUserLanguageUseCase,
    GetOneRegularUserProfileUseCase,
    SyncUserOrganizationsUsecase,
    DeleteAccountRegularUserUsecase,
    FinishOldAccountDeletionsUseCase,
    // Access Requests
    GetManyNewAccessRequestsUseCase,
    GetManyRejectedAccessRequestsUseCase,
    CreateAccessRequestUseCase,
    GetAccessRequestUseCase,
    DeleteAccessRequestUseCase,
    ApproveAccessRequestUseCase,
    RejectAccessRequestUseCase,
    GetAccessRequestsForDownloadUseCase,
    JoinOrganizationByAccessCodeUsecase,
    CancelAccessRequestUsecase,
    GetRejectedAccessRequestUsecase,
    // Location
    GetCitiesUseCase,
    GetCountiesUseCase,
    GetCitiesByCountyIdUseCase,
    // Activity Types
    CreateActivityTypeUseCase,
    UpdateActivityTypeUseCase,
    ActivateActivityTypeUseCase,
    ArchiveActivityTypeUseCase,
    GetOneActivityTypeUseCase,
    GetManyActivityTypeUseCase,
    // Volunteers
    GetOneVolunteerUsecase,
    CreateVolunteerUseCase,
    ArchiveVolunteerUsecase,
    BlockVolunteerUsecase,
    ActivateVolunteerUsecase,
    CreateVolunteerProfileUseCase,
    GetManyVolunteersUseCase,
    UpdateVolunteerProfileUsecase,
    UpdateVolunteerDetailsUsecase,
    AddVolunteerUseCase,
    GetVolunteerEventsUseCase,
    GetPendingApprovalsUseCase,
    ImportVolunteersUseCase,
    GetVolunteersForDownloadUseCase,
    GetVolunteerProfileUsecase,
    GetVolunteersUserDataForNotificationsUsecase,
    GetVolunteerOrganizationStatusUsecase,
    // Announcement
    GetOneAnnouncementUseCase,
    GetManyAnnouncementUseCase,
    CreateAnnouncementUseCase,
    UpdateAnnouncementUseCase,
    ChangeAnnouncementStatusUseCase,
    DeleteAnnouncementUseCase,
    CreateEventUseCase,
    GetManyAnouncementsByUserAsUsecase,
    RespondToAnnouncementUseCase,
    GetAnnouncementResponsesUseCase,
    GetAnnouncementCountersUseCase,
    ListAdminOrganizationsUseCase,
    ListAdminVolunteersUseCase,
    GetVolunteerReportUseCase,
    GetVolunteerPersonalStatisticsUsecase,
    // Events
    CreateEventUseCase,
    GetOneEventUseCase,
    UpdateEventUseCase,
    DeleteEventUseCase,
    PublishEventUseCase,
    ArchiveEventUseCase,
    GetManyEventUseCase,
    GetEventCountersUseCase,
    GetManyForDownloadEventUseCase,
    GetMyEventsUsecase,
    GetMyEventsCountsUsecase,
    GetOneEventWithVolunteerStatusUsecase,
    GetEventsByOrganizationUsecase,
    // Events RSVP
    CreateEventRSVPUseCase,
    GetOneEventRSVPUseCase,
    DeleteEventRSVPUseCase,
    GetManyEventRSVPUseCase,
    GetEventCandidatesUseCase,
    AddVolunteersToEventUseCase,
    DownloadEventRegistrationsUseCase,
    GetManyEventRegistrationsUseCase,
    DecideEventRegistrationUseCase,
    GetManyForDownloadEventRSVPUseCase,
    // Activity Log
    CreateActivityLogByAdmin,
    GetOneActivityLogUsecase,
    UpdateActivityLogUsecase,
    ApproveActivityLogUsecase,
    RejectActivityLogUsecase,
    GetManyActivityLogsUsecase,
    GetActivityLogCountersUsecase,
    GetManyForDownloadActivityLogUseCase,
    GetActivityLogCountUsecase,
    CreateActivityLogByRegularUser,
    CancelActivityLogUsecase,
    // Actions Archive
    GetManyActionsArchiveUseCase,
    GetManyNewsUsecase,
    GetUnreadNewsCountUsecase,
    MarkNewsSeenUsecase,
    // Dashboard
    GetDashboardVolunteerStatusTimeseriesUsecase,
    GetDashboardVolunteerGroupedUsecase,
    GetDashboardVolunteersHoursUseCase,
    GetDashboardVolunteersStatusUseCase,
    // Push Notifications
    RegisterDevicePushTokenUseCase,
    UnregisterDevicePushTokenUseCase,
    GetVolunteerMonthlyNewsStatisticsUsecase,
    // Contracts
    GetManyContractsUsecase,
    CountContractsByStatusUsecase,
    ContractModelsUsecase,
    GetOneContractUsecase,
    GetContractFileUsecase,
    GetContractsForDownloadUsecase,
    DeleteContractUsecase,
    UploadContractUsecase,
    SensitiveActionUsecase,
    ChangeEmailUsecase,
    DeleteOrganizationUsecase,
    OrganizationBackupUsecase,
    GetDashboardOverviewUsecase,
    DeleteVolunteerUsecase,
    CertificateUsecase,
    GetVolunteerContractHistoryUsecase,
    GetVicStatisticsUsecase,
    // Notifications
    UpdateSettingsUsecase,
  ],
})
export class UseCaseModule {}
