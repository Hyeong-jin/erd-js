-- Synthetic ERwin-style DDL sample (SPEC-DB-001 decision 13). Not real ERwin output.
USE [hr]
go

SET ANSI_NULLS ON
GO

CREATE TABLE [dbo].[DEPT]
(
    [DEPT_ID]            int IDENTITY ( 1,1 ) ,
    [DEPT_NAME]          varchar(50) NOT NULL ,
    [LOCATION]           VARCHAR(100) CONSTRAINT [DF_LOC] DEFAULT 'Seoul' NULL
)
ON [PRIMARY]
go

ALTER TABLE [dbo].[DEPT]
    ADD CONSTRAINT [XPKDEPT] PRIMARY KEY CLUSTERED ([DEPT_ID] ASC)
go

ALTER TABLE [dbo].[DEPT]
    ADD CONSTRAINT [XAK1DEPT] UNIQUE NONCLUSTERED ([DEPT_NAME] ASC)
go

EXEC sp_addextendedproperty 'MS_Description', 'Department', 'SCHEMA', 'dbo', 'TABLE', 'DEPT'
go

EXECUTE sp_addextendedproperty @name = N'MS_Description', @value = N'Department''s name', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'DEPT', @level2type = N'COLUMN', @level2name = N'DEPT_NAME'
go

CREATE TABLE [dbo].[Emp]
(
    [EmpId]              bigint IDENTITY NOT NULL,
    [DEPT_ID]            int NULL,
    [EMP_NAME]           nvarchar(40) NOT NULL,
    [HIRED_AT]           datetime2 DEFAULT getdate() NOT NULL,
    [SALARY]             decimal(10,2) DEFAULT 0 NOT NULL,
    [ACTIVE]             bit DEFAULT 1 NOT NULL,
    CONSTRAINT [XPKEMP] PRIMARY KEY CLUSTERED ([EmpId] ASC),
    CONSTRAINT [XAK1EMP] UNIQUE ([EMP_NAME]),
    CONSTRAINT [R_1] FOREIGN KEY ([DEPT_ID]) REFERENCES [dbo].[DEPT] ([DEPT_ID]) ON DELETE SET NULL
)
go

CREATE TABLE "dbo"."PROJECT"
(
    "PROJECT_NO"         smallint IDENTITY(1,1) NOT NULL,
    LEAD_EMP_ID          bigint NOT NULL,
    BUDGET               decimal NULL,
    NOTE                 nvarchar(max) NULL,
    FEE                  money NULL,
    PRIMARY KEY (PROJECT_NO)
)
go

ALTER TABLE [dbo].[PROJECT]
    ADD CONSTRAINT [R_2] FOREIGN KEY ([LEAD_EMP_ID]) REFERENCES [dbo].[Emp]([EmpId]) ON DELETE CASCADE ON UPDATE NO ACTION
go

CREATE NONCLUSTERED INDEX [XIE1EMP] ON [dbo].[Emp] ([DEPT_ID] ASC, [EMP_NAME] ASC)
go

CREATE INDEX [XIE2EMP] ON [dbo].[Emp] (UPPER([EMP_NAME]))
go

CREATE VIEW [dbo].[V_EMP] AS SELECT * FROM [dbo].[Emp]
go

GRANT SELECT ON [dbo].[DEPT] TO [reporting]
go

CREATE TABLE [dbo].[BROKEN] ([ID] int NOT, [NAME] text)
go
