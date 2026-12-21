cask "branchtrace" do
  version "0.1.1"
  sha256 "c66012585f53ef7ce28db5c513aa39d852d555a89eaf1f1a0c3db768a34c8518"

  url "https://github.com/yangyanlei-jiang/BranchTrace/releases/download/v#{version}/BranchTrace-macOS.zip"
  name "BranchTrace"
  desc "Review Git changes along call graphs"
  homepage "https://github.com/yangyanlei-jiang/BranchTrace"

  depends_on macos: :ventura

  app "BranchTrace.app"
end
